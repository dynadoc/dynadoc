import { createHash } from 'crypto'
import fs from 'fs'
import fsp from 'fs/promises'
import path from 'path'
import { Transform } from 'stream'
import { pipeline } from 'stream/promises'
import { promisify } from 'util'
import { crc32, inflateRaw } from 'zlib'
import { DocumentFormatError, PART_FOLDERS, type TreeItem } from './format'
import { convertibleText, fromPortableLinks } from './links'
import { partStream, type OpenedDocument } from './read'
import { extraFolder, otherFields, stampOf, writeState, type WorkingState } from './state'

const inflateRawAsync = promisify(inflateRaw)

/** Parts up to this size are decompressed in one step, outside this thread. */
const SMALL_PART = 16 * 1024 * 1024
/** Items unpacked at the same time. */
const AT_ONCE = 6

/** Copies one part, and fails when it is damaged. */
async function* readPart(document: OpenedDocument, name: string): AsyncGenerator<Buffer> {
  const { zip } = document
  if (!zip.entries.has(name)) {
    throw new DocumentFormatError('DOCUMENT_DAMAGED', `The part ${name} is missing.`)
  }
  const entry = zip.entry(name)
  let crc = 0
  let size = 0
  try {
    if (entry.compressedSize > 0) {
      const isSmall = Math.max(entry.compressedSize, entry.uncompressedSize) <= SMALL_PART
      const chunks =
        isSmall && entry.compressionMethod === 8 && !entry.isEncrypted()
          ? [await inflateSmall(document, name)]
          : await partStream(zip, name)
      for await (const chunk of chunks) {
        size += chunk.length
        // The limits were checked against the declared size.
        if (size > entry.uncompressedSize) break
        crc = crc32(chunk as Buffer, crc)
        yield chunk as Buffer
      }
    }
  } catch (error) {
    if (error instanceof DocumentFormatError) throw error
    console.warn(`[document format] ${name}: ${(error as Error).message}`)
    throw new DocumentFormatError('DOCUMENT_DAMAGED', `The part ${name} is damaged.`)
  }
  if (size !== entry.uncompressedSize || crc !== entry.crc32) {
    throw new DocumentFormatError('DOCUMENT_DAMAGED', `The part ${name} is damaged.`)
  }
}

async function inflateSmall({ zip }: OpenedDocument, name: string): Promise<Buffer> {
  const entry = zip.entry(name)
  const raw = Buffer.allocUnsafe(entry.compressedSize)
  const read = await zip.read(raw, raw.length, await zip.dataOffset(entry))
  if (read < raw.length) throw new Error('the file is cut')
  return inflateRawAsync(raw, { maxOutputLength: Math.max(entry.uncompressedSize, 1) })
}

/** Runs `work` on every item, a few at a time. Stops at the first error. */
async function forEachItem(
  items: TreeItem[],
  work: (item: TreeItem) => Promise<void>
): Promise<void> {
  const queue = items.values()
  let hasFailed = false
  const worker = async (): Promise<void> => {
    for (const item of queue) {
      if (hasFailed) return
      try {
        await work(item)
      } catch (error) {
        hasFailed = true
        throw error
      }
    }
  }
  // All of them are waited for: the caller deletes the folder they write to.
  const results = await Promise.allSettled(Array.from({ length: AT_ONCE }, worker))
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) throw failed.reason
}

async function* readItem(document: OpenedDocument, item: TreeItem): AsyncGenerator<Buffer> {
  for (const part of item.parts ?? []) yield* readPart(document, part)
}

async function writeNew(target: string, content: AsyncIterable<Buffer>): Promise<string> {
  const hash = createHash('sha256')
  const count = new Transform({
    transform(chunk, _encoding, done) {
      hash.update(chunk)
      done(null, chunk)
    }
  })
  await fsp.mkdir(path.dirname(target), { recursive: true })
  await pipeline(content, count, fs.createWriteStream(target, { flags: 'wx' }))
  return hash.digest('hex')
}

function isTextItem(item: TreeItem): 'html' | 'json' | null {
  if (item.kind === 'text') return 'html'
  return item.kind === 'data' ? 'json' : null
}

/** Total size of what will be written, for the limits checked before writing. */
export function unpackedBytes(document: OpenedDocument): number {
  let total = 0
  for (const item of document.items.values()) {
    for (const part of item.parts ?? []) {
      total += document.zip.entries.get(part)?.uncompressedSize ?? 0
    }
  }
  // Unknown parts are kept in the working copy too.
  const used = partsInUse(document)
  for (const [name, entry] of document.zip.entries) {
    if (!used.has(name)) total += entry.uncompressedSize
  }
  return total
}

const partsInUse = (document: OpenedDocument): Set<string> =>
  new Set(document.tree.items.flatMap((item) => item.parts ?? []))

/**
 * Writes the content of a document into `staging`, an empty folder.
 *
 * `root` is where it will be moved: links to its own files get that path.
 * Returns the state to give to `rememberUnpacked` once it is there.
 */
export async function unpackDocument(
  document: OpenedDocument,
  archive: string,
  staging: string,
  root: string
): Promise<WorkingState> {
  const state: WorkingState = {
    root,
    archive,
    archiveStamp: await stampOf(archive),
    files: {},
    folders: {}
  }
  state.tree = { ...document.tree }
  delete state.tree.items
  state.manifest = { ...document.manifest }
  delete state.manifest.main

  await fsp.mkdir(staging, { recursive: true })
  await forEachItem(document.tree.items, async (item) => {
    const relative = document.pathById.get(item.id)!
    const target = path.join(staging, ...relative.split('/'))
    if (item.kind === 'folder') {
      await fsp.mkdir(target, { recursive: true })
      state.folders[relative] = { id: item.id, ...otherFields(item) }
      return
    }
    try {
      const textKind = isTextItem(item)
      let hash: string
      if (textKind) {
        const chunks: Buffer[] = []
        for await (const chunk of readItem(document, item)) chunks.push(chunk)
        const data = Buffer.concat(chunks)
        hash = createHash('sha256').update(data).digest('hex')
        const text = convertibleText(data, textKind)
        const content = text === null ? data : fromPortableLinks(text, root, textKind)
        await fsp.mkdir(path.dirname(target), { recursive: true })
        await fsp.writeFile(target, content, { flag: 'wx' })
      } else {
        hash = await writeNew(target, readItem(document, item))
      }
      const { size, mtimeMs } = await fsp.stat(target)
      // A hash that differs from the tree is a part edited with another tool:
      // the checksum of the ZIP has just shown that it is not damaged.
      state.files[relative] = { id: item.id, size, mtimeMs, hash, ...otherFields(item) }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const detail = `Two files cannot be told apart on this computer: ${relative}`
      throw new DocumentFormatError('DOCUMENT_DAMAGED', detail)
    }
  })
  return state
}

/** Not parts of another version: ours, and what macOS adds to a ZIP. */
const SKIPPED_FOLDERS = new Set([...Object.values(PART_FOLDERS), '__MACOSX'])

/** Keeps the parts this version does not know, then writes the state. */
export async function rememberUnpacked(
  document: OpenedDocument,
  folder: string,
  state: WorkingState
): Promise<void> {
  const extra = extraFolder(folder)
  await fsp.rm(extra, { recursive: true, force: true })
  const used = partsInUse(document)
  for (const name of document.zip.entries.keys()) {
    const [top, ...rest] = name.split('/')
    // At the top, only known names count: older versions add files there.
    if (rest.length === 0 || name.endsWith('/') || used.has(name) || SKIPPED_FOLDERS.has(top))
      continue
    if (name.split('/').some((segment) => !segment || segment === '..' || segment === '.')) continue
    if (name.includes('\\') || name.includes(':')) continue
    const target = path.join(extra, ...name.split('/'))
    try {
      await writeNew(target, readPart(document, name))
    } catch (error) {
      // Nothing this version shows depends on it.
      console.warn(`The part ${name} could not be kept`, error)
      await fsp.rm(target, { force: true })
    }
  }
  await writeState(folder, state)
}
