import {
  FORMAT_NAME,
  MANIFEST_PART,
  POLICY_PART,
  TREE_PART,
  DocumentFormatError,
  assertReadable,
  damaged,
  isSimple,
  pathsOf,
  type ContentItem,
  type Manifest,
  type Piece,
  type Policy,
  type Tree,
  type TreeItem
} from './format'
import { crc32, createInflateRaw } from 'zlib'
import type { Readable } from 'stream'
import { isFields } from './content'
import { ZipReader } from './zip'

export type OpenedDocument = {
  filePath: string
  zip: ZipReader
  manifest: Manifest
  tree: Tree
  items: Map<string, TreeItem>
  /** Item ID of each path, and the reverse. */
  idByPath: Map<string, string>
  pathById: Map<string, string>
}

const MAX_ENTRIES = 200_000
/** The lists of a document: far more than a real document needs. */
const MAX_JSON = 256 * 1024 * 1024

/** The content of a part, decompressed. The caller checks its size. */
export async function partStream(zip: ZipReader, name: string): Promise<Readable> {
  const entry = zip.entry(name)
  if (entry.isEncrypted() || (entry.compressionMethod !== 0 && entry.compressionMethod !== 8)) {
    throw damaged(`The part ${name} cannot be read.`)
  }
  const raw = await zip.rawStream(entry)
  if (entry.compressionMethod === 0) return raw
  const inflate = createInflateRaw()
  raw.on('error', (error) => inflate.destroy(error))
  inflate.on('close', () => raw.destroy())
  return raw.pipe(inflate)
}

/** A part that is one JSON object. */
export async function readJson(zip: ZipReader, name: string): Promise<Record<string, unknown>> {
  try {
    const { uncompressedSize } = zip.entry(name)
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of await partStream(zip, name)) {
      size += chunk.length
      if (size > Math.min(MAX_JSON, uncompressedSize)) throw new Error('its size is wrong')
      chunks.push(chunk as Buffer)
    }
    const data = Buffer.concat(chunks)
    if (crc32(data) !== zip.entry(name).crc32) throw new Error('its checksum is wrong')
    const value = JSON.parse(data.toString('utf-8'))
    if (!isFields(value)) throw new Error('it is not an object')
    return value
  } catch (error) {
    if (error instanceof DocumentFormatError) throw error
    throw damaged(`The part ${name} is damaged (${(error as Error).message}).`)
  }
}

const isPiece = (value: unknown): value is Piece =>
  isFields(value) && typeof value.part === 'string'

export const contentPart = (id: string): string => `content/${id}/item.json`

export async function readContentItem(zip: ZipReader, item: TreeItem): Promise<ContentItem> {
  const name = contentPart(item.id)
  const content = (await readJson(zip, name)) as ContentItem
  const { type, pieces, changes, protected: passages = [] } = content
  const isValid =
    type === item.kind &&
    Array.isArray(pieces) &&
    pieces.every(isPiece) &&
    (changes === undefined || isPiece(changes)) &&
    Array.isArray(passages)
  if (!isValid) throw damaged(`The part ${name} is not valid.`)
  return content
}

/** Null when the document has none. */
export async function readPolicy(zip: ZipReader): Promise<Policy | null> {
  if (!zip.entries.has(POLICY_PART)) return null
  const policy = await readJson(zip, POLICY_PART)
  if (!isFields(policy.items)) throw damaged(`The part ${POLICY_PART} is not valid.`)
  return policy as Policy
}

/** Reads and checks the lists of a document. Its parts are not read yet. */
export async function openDocument(filePath: string): Promise<OpenedDocument> {
  let zip: ZipReader
  try {
    zip = await ZipReader.open(filePath, MAX_ENTRIES)
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException
    if (code || /too many files/.test(message)) throw error
    throw damaged(`The file cannot be read (${message}).`)
  }
  let isKept = false
  try {
    const manifest = zip.entries.has(MANIFEST_PART)
      ? ((await readJson(zip, MANIFEST_PART)) as Manifest)
      : null
    if (manifest?.format !== FORMAT_NAME) {
      throw new DocumentFormatError(
        'DOCUMENT_UNKNOWN',
        'This file is not a Dynadoc document, or it was made before the current file format.'
      )
    }
    if (zip.repeatedName) throw damaged(`It lists the same file twice: ${zip.repeatedName}`)
    assertReadable(manifest)
    if (!zip.entries.has(TREE_PART)) throw damaged('Its list of files is missing.')
    const tree = (await readJson(zip, TREE_PART)) as Tree
    const pathById = pathsOf(tree)
    const idByPath = new Map([...pathById].map(([id, itemPath]) => [itemPath, id]))
    if (idByPath.size !== pathById.size) throw damaged('Two items have the same name.')
    for (const { name, kind, part } of tree.items) {
      if (isSimple(kind) && typeof part !== 'string') throw damaged(`"${name}" has no content.`)
    }
    isKept = true
    const items = new Map(tree.items.map((item) => [item.id, item]))
    return { filePath, zip, manifest, tree, items, idByPath, pathById }
  } finally {
    if (!isKept) await zip.close()
  }
}
