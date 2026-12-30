import { createHash } from 'crypto'
import fs from 'fs'
import fsp from 'fs/promises'
import path from 'path'
import { Transform } from 'stream'
import { pipeline } from 'stream/promises'
import { promisify } from 'util'
import { crc32, inflateRaw } from 'zlib'
import {
  DocumentFormatError,
  HISTORY_FOLDER,
  HISTORY_PART,
  OWN_FOLDERS,
  damaged,
  isSimple,
  type ContentItem,
  type KeptVersion,
  type Piece,
  type Policy,
  type TreeItem
} from './format'
import {
  fromPieces,
  fromPortableJson,
  isFields,
  joinSettings,
  protectedPart,
  sideFileName,
  without,
  writeCanvas,
  type Place
} from './content'
import { fromPortableLinks, ItemLinks } from './links'
import { linksKey } from './pack'
import {
  contentPart,
  partStream,
  readContentItem,
  readJson,
  readPolicy,
  type OpenedDocument
} from './read'
import {
  extraFolder,
  otherContentFields,
  otherFields,
  readState,
  stampOf,
  writeState,
  type WorkingState
} from './state'
import { ZipReader } from './zip'

const inflateRawAsync = promisify(inflateRaw)

/** Parts up to this size are decompressed in one step, outside this thread. */
const SMALL_PART = 16 * 1024 * 1024
/** Items unpacked at the same time. */
const AT_ONCE = 6

/** Limits of what a document may become once unpacked. */
export type UnpackLimits = {
  maxTotalBytes: number
  maxEntries: number
  /** Above this size, the archive must also respect maxRatio. */
  ratioFloorBytes: number
  maxRatio: number
}

type Archive = Pick<OpenedDocument, 'zip'>

/** Copies one part, and fails when it is damaged. */
async function* readPart(document: Archive, name: string): AsyncGenerator<Buffer> {
  const { zip } = document
  if (!zip.entries.has(name)) {
    throw damaged(`The part ${name} is missing.`)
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
    throw damaged(`The part ${name} is damaged.`)
  }
  if (size !== entry.uncompressedSize || crc !== entry.crc32) {
    throw damaged(`The part ${name} is damaged.`)
  }
}

async function inflateSmall({ zip }: Archive, name: string): Promise<Buffer> {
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

async function readWhole(document: OpenedDocument, parts: string[]): Promise<Buffer> {
  const chunks: Buffer[] = []
  for (const part of parts) {
    for await (const chunk of readPart(document, part)) chunks.push(chunk)
  }
  return Buffer.concat(chunks)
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

async function writeText(target: string, content: Buffer | string): Promise<void> {
  await fsp.mkdir(path.dirname(target), { recursive: true })
  await fsp.writeFile(target, content, { flag: 'wx' })
}

/**
 * Counts what is written. A part can be used by several items, so the size of
 * the file says too little about the size of the document.
 */
class Budget {
  private used = 0

  constructor(
    private readonly document: Archive & { items?: OpenedDocument['items'] },
    private readonly limits: UnpackLimits
  ) {
    const { zip, items } = document
    if (Math.max(zip.entries.size, items?.size ?? 0) > limits.maxEntries) {
      throw new Error('This document has too many files to be opened safely.')
    }
    this.assertFits(
      [...zip.entries.values()].reduce((sum, { uncompressedSize }) => sum + uncompressedSize, 0)
    )
  }

  private assertFits(total: number): void {
    const { maxTotalBytes, ratioFloorBytes, maxRatio } = this.limits
    const isBomb = total > ratioFloorBytes && total > this.document.zip.bytes * maxRatio
    if (total > maxTotalBytes || isBomb) {
      throw new Error('This document is too large to be opened safely once unpacked.')
    }
  }

  take(parts: string[]): string[] {
    for (const part of parts) {
      this.used += this.document.zip.entries.get(part)?.uncompressedSize ?? 0
    }
    this.assertFits(this.used)
    return parts
  }
}

const partNames = (pieces: Piece[]): string[] => pieces.map(({ part }) => part)

/** Everything needed to write the files of one document. */
type Unpacking = {
  document: OpenedDocument
  budget: Budget
  place: Place
  policy: Policy | null
  exportPaths: Record<string, string>
}

async function readText(
  { document, budget, place }: Unpacking,
  pieces: Piece[],
  passages: string[] = []
): Promise<Buffer | string> {
  const values = new Map<string, Buffer>()
  for (const id of passages) {
    values.set(id, await readWhole(document, budget.take([protectedPart(id)])))
  }
  const data = await readWhole(document, budget.take(partNames(pieces)))
  return fromPieces(data, place, values)
}

async function writeContent(
  unpacking: Unpacking,
  item: TreeItem,
  content: ContentItem,
  target: string
): Promise<void> {
  const { document, budget, place, policy, exportPaths } = unpacking
  if (content.type === 'text') {
    await writeText(target, await readText(unpacking, content.pieces, content.protected))
    const writeSide = (
      side: 'info' | 'settings',
      value: Record<string, unknown>
    ): Promise<void> => {
      const text = fromPortableLinks(
        JSON.stringify(value, null, 2),
        place.root,
        'json',
        place.links
      )
      return writeText(path.join(path.dirname(target), sideFileName(item.name, side)), text)
    }
    if (content.info) await writeSide('info', content.info)
    if (content.policy || content.settings) {
      const rules = policy?.items[item.id]
      // Never "no protection" because the rules cannot be found.
      if (content.policy && !isFields(rules))
        throw damaged(`The rules of "${item.name}" are missing.`)
      await writeSide('settings', joinSettings(content.settings ?? {}, rules ?? {}, exportPaths))
    }
    return
  }
  const state = await readWhole(document, budget.take(partNames(content.pieces)))
  if (content.type === 'sheet') return writeText(target, state)
  let changes: string[] = []
  if (content.changes) {
    const { part } = content.changes
    try {
      changes = JSON.parse((await readWhole(document, budget.take([part]))).toString('utf-8'))
    } catch (error) {
      if (error instanceof DocumentFormatError) throw error
    }
    if (!Array.isArray(changes) || changes.length === 0)
      throw damaged(`The part ${part} is damaged.`)
  }
  await writeText(
    target,
    writeCanvas({ state: state.length > 0 ? state : null, changes, data: content.data ?? {} })
  )
}

async function writeSimple(unpacking: Unpacking, item: TreeItem, target: string): Promise<boolean> {
  const { document, budget, place } = unpacking
  if (!item.part) throw damaged(`"${item.name}" has no content.`)
  budget.take([item.part])
  if (item.kind !== 'data') {
    return (await writeNew(target, readPart(document, item.part))) === item.hash
  }
  const data = await readWhole(document, [item.part])
  await writeText(target, fromPortableJson(data, place))
  return createHash('sha256').update(data).digest('hex') === item.hash
}

/** The versions the user kept, in the hidden folder the editor reads. */
async function writeHistory(unpacking: Unpacking, staging: string): Promise<void> {
  const { document, budget } = unpacking
  if (!document.zip.entries.has(HISTORY_PART)) return
  const { versions } = (await readJson(document.zip, HISTORY_PART)) as { versions?: KeptVersion[] }
  if (!Array.isArray(versions)) throw damaged(`The part ${HISTORY_PART} is not valid.`)
  for (const version of versions) {
    const { path: name, kind, pieces } = version
    if (!isSafePath(name) || !Array.isArray(pieces)) {
      throw damaged(`The part ${HISTORY_PART} is not valid.`)
    }
    const target = path.join(staging, HISTORY_FOLDER, ...name.split('/'))
    if (kind === 'text') {
      await writeText(target, await readText(unpacking, pieces, version.protected))
      continue
    }
    const parts = budget.take(partNames(pieces))
    const chunks = async function* (): AsyncGenerator<Buffer> {
      for (const part of parts) yield* readPart(document, part)
    }
    await writeNew(target, chunks())
  }
}

const isSafePath = (name: unknown): name is string =>
  typeof name === 'string' &&
  !(process.platform === 'win32' ? /[\\:]/ : /\\/).test(name) &&
  name.split('/').every((segment) => segment && segment !== '..' && segment !== '.')

/**
 * Writes the content of a document into `staging`, an empty folder.
 *
 * `root` is where it will be moved: links to its own files get that path.
 * Returns the state to give to `rememberUnpacked` once it is there.
 */
export async function unpackDocument(
  document: OpenedDocument,
  staging: string,
  root: string,
  limits: UnpackLimits
): Promise<WorkingState> {
  const { filePath: archive, tree, manifest, pathById } = document
  const budget = new Budget(document, limits)
  const filePaths = new Map(
    [...pathById].filter(([id]) => document.items.get(id)!.kind !== 'folder')
  )
  const { exportPaths = {} } = (await readState(root)) ?? {}
  const policy = await readPolicy(document.zip)
  const state: WorkingState = {
    root,
    archive,
    archiveStamp: await stampOf(archive),
    links: linksKey(filePaths),
    exportPaths,
    files: {},
    folders: {},
    tree: without(tree, 'items'),
    manifest: without(manifest, 'main'),
    ...(policy && { policy: without(policy, 'items') })
  }
  const place = { root, links: new ItemLinks(filePaths) }
  const unpacking: Unpacking = { document, budget, place, policy, exportPaths }

  await fsp.mkdir(staging, { recursive: true })
  await forEachItem(tree.items, async (item) => {
    const relative = pathById.get(item.id)!
    const target = path.join(staging, ...relative.split('/'))
    const other = otherFields(item)
    if (item.kind === 'folder') {
      await fsp.mkdir(target, { recursive: true })
      state.folders[relative] = { id: item.id, ...(other && { other }) }
      return
    }
    try {
      let content: ContentItem | undefined
      // A part edited with another tool has another hash. The checksum of the
      // ZIP shows that it is not damaged; the next save reads it again.
      let isAsListed = true
      if (isSimple(item.kind) || !document.zip.entries.has(contentPart(item.id))) {
        isAsListed = await writeSimple(unpacking, item, target)
      } else {
        content = await readContentItem(document.zip, item)
        await writeContent(unpacking, item, content, target)
      }
      const { size, mtimeMs } = await fsp.stat(target)
      const otherContent = content && otherContentFields(content)
      state.files[relative] = {
        id: item.id,
        size,
        mtimeMs: isAsListed ? mtimeMs : -1,
        ...(other && { other }),
        ...(otherContent && { content: otherContent })
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      throw damaged(`Two files cannot be told apart on this computer: ${relative}`)
    }
  })
  await writeHistory(unpacking, staging)
  return state
}

/** Keeps the parts this version does not know, then writes the state. */
export async function rememberUnpacked(
  document: OpenedDocument,
  folder: string,
  state: WorkingState
): Promise<void> {
  const extra = extraFolder(folder)
  await fsp.rm(extra, { recursive: true, force: true })
  for (const name of document.zip.entries.keys()) {
    const [top, ...rest] = name.split('/')
    // At the top, only the names of the format count. macOS adds its own folder.
    const isOwn = rest.length === 0 || OWN_FOLDERS.has(top) || top === '__MACOSX'
    if (isOwn || !isSafePath(name)) continue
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

/**
 * Unpacks the `.zip` of a shared link: the server sends a folder that way, which
 * can be only a part of a document. It is not a document file.
 */
export async function unpackFolder(
  archive: string,
  staging: string,
  limits: UnpackLimits
): Promise<void> {
  const zip = await ZipReader.open(archive, limits.maxEntries)
  try {
    if (zip.repeatedName) throw damaged(`It lists the same file twice: ${zip.repeatedName}`)
    new Budget({ zip }, limits)
    await fsp.mkdir(staging, { recursive: true })
    for (const name of zip.entries.keys()) {
      const isFolder = name.endsWith('/')
      const relative = isFolder ? name.slice(0, -1) : name
      if (!isSafePath(relative)) throw damaged(`This name is not allowed: ${name}`)
      const target = path.join(staging, ...relative.split('/'))
      if (isFolder) await fsp.mkdir(target, { recursive: true })
      else await writeNew(target, readPart({ zip }, name))
    }
  } finally {
    await zip.close()
  }
}
