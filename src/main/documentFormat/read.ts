import {
  FORMAT_NAME,
  MANIFEST_PART,
  TREE_PART,
  DocumentFormatError,
  assertReadable,
  pathsOf,
  type Manifest,
  type Tree,
  type TreeItem
} from './format'
import { createInflateRaw } from 'zlib'
import type { Readable } from 'stream'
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
/** manifest.json and tree.json: far more than a real document needs. */
const MAX_JSON = 256 * 1024 * 1024

/** The content of a part, decompressed. The caller checks its size. */
export async function partStream(zip: ZipReader, name: string): Promise<Readable> {
  const entry = zip.entry(name)
  if (entry.isEncrypted() || (entry.compressionMethod !== 0 && entry.compressionMethod !== 8)) {
    throw new DocumentFormatError('DOCUMENT_DAMAGED', `The part ${name} cannot be read.`)
  }
  const raw = await zip.rawStream(entry)
  if (entry.compressionMethod === 0) return raw
  const inflate = createInflateRaw()
  raw.on('error', (error) => inflate.destroy(error))
  inflate.on('close', () => raw.destroy())
  return raw.pipe(inflate)
}

async function readJson(zip: ZipReader, name: string): Promise<unknown> {
  const { uncompressedSize } = zip.entry(name)
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of await partStream(zip, name)) {
    size += chunk.length
    if (size > Math.min(MAX_JSON, uncompressedSize)) {
      throw new DocumentFormatError('DOCUMENT_DAMAGED', `The part ${name} is not valid.`)
    }
    chunks.push(chunk as Buffer)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf-8'))
}

/**
 * Reads the list of parts of a format 2 document. Null when the file is a
 * document of the first format: a ZIP of its folder, without a tree.
 */
export async function openDocument(filePath: string): Promise<OpenedDocument | null> {
  const zip = await ZipReader.open(filePath, MAX_ENTRIES)
  let isKept = false
  try {
    if (!zip.entries.has(MANIFEST_PART)) return null
    let manifest: Manifest
    try {
      manifest = (await readJson(zip, MANIFEST_PART)) as Manifest
    } catch (error) {
      // A first format document may hold a file with this name.
      if (!zip.entries.has(TREE_PART)) return null
      throw new DocumentFormatError('DOCUMENT_DAMAGED', String((error as Error).message))
    }
    if (manifest?.format !== FORMAT_NAME) return null
    if (zip.repeatedName) {
      throw new Error(`This document lists the same file twice: ${zip.repeatedName}`)
    }
    assertReadable(manifest)
    let tree: Tree
    try {
      tree = (await readJson(zip, TREE_PART)) as Tree
    } catch (error) {
      const detail = `Its list of files cannot be read (${(error as Error).message}).`
      throw new DocumentFormatError('DOCUMENT_DAMAGED', detail)
    }
    const pathById = pathsOf(tree)
    const idByPath = new Map([...pathById].map(([id, itemPath]) => [itemPath, id]))
    if (idByPath.size !== pathById.size) {
      throw new DocumentFormatError('DOCUMENT_DAMAGED', 'Two items have the same name.')
    }
    isKept = true
    const items = new Map(tree.items.map((item) => [item.id, item]))
    return { filePath, zip, manifest, tree, items, idByPath, pathById }
  } finally {
    if (!isKept) await zip.close()
  }
}
