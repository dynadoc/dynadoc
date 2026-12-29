/**
 * The names and rules of the document format 2 (`.xddoc`).
 * The specification is docs/FILE_FORMAT.md: change both together.
 */
import path from 'path'

export const MIMETYPE = 'application/vnd.dynadoc.document+zip'
export const FORMAT_NAME = 'dynadoc'
export const FORMAT_VERSION = '2.0'
/** What a reader must understand to open a file written by this version. */
export const FEATURES = ['tree/1']

export const MANIFEST_PART = 'manifest.json'
export const TREE_PART = 'tree.json'
/** Shown by versions of Dynadoc that only know the first format. */
export const NOTICE_PART = 'index.html'

/** Private folder of a working copy: item IDs, and parts of other apps. */
export const STATE_FOLDER = '.dynadoc'

export type ItemKind = 'folder' | 'text' | 'data' | 'media' | 'code' | 'file'

export type TreeItem = {
  id: string
  name: string
  kind: ItemKind
  /** ID of the folder that holds it. Absent at the top. */
  parent?: string
  /** Read one after the other, they are the content of the item. */
  parts?: string[]
  size?: number
  /** SHA-256 of the content, in hexadecimal. */
  hash?: string
  [other: string]: unknown
}

export type Tree = { items: TreeItem[]; [other: string]: unknown }

export type Manifest = {
  format: string
  version: string
  id: string
  requires: string[]
  main?: string
  savedBy?: string
  [other: string]: unknown
}

/** Folder of the archive for each kind of item. */
export const PART_FOLDERS: Record<Exclude<ItemKind, 'folder'>, string> = {
  text: 'content',
  data: 'data',
  media: 'media',
  code: 'code',
  file: 'files'
}

const KINDS: [Exclude<ItemKind, 'folder' | 'file'>, string][] = [
  ['text', '.html .htm'],
  ['data', '.json'],
  ['code', '.css .js .mjs .ts'],
  [
    'media',
    '.png .jpg .jpeg .gif .webp .avif .heic .svg .bmp .tif .tiff .ico ' +
      '.mp4 .m4v .mov .webm .mkv .avi .mp3 .m4a .aac .ogg .opus .wav .flac'
  ]
]
const KIND_OF = new Map(
  KINDS.flatMap(([kind, list]) => list.split(' ').map((extension) => [extension, kind] as const))
)

export const extensionOf = (name: string): string => path.extname(name).toLowerCase()
export const kindOf = (name: string): Exclude<ItemKind, 'folder'> =>
  KIND_OF.get(extensionOf(name)) ?? 'file'

/** An extension that is safe in the name of a part. */
export const partExtension = (name: string): string => {
  const extension = extensionOf(name)
  return /^\.[a-z0-9]{1,12}$/.test(extension) ? extension : '.bin'
}

/** Prefix of the messages the interface translates (documentFormatErrors.ts). */
export class DocumentFormatError extends Error {
  constructor(code: 'DOCUMENT_TOO_NEW' | 'DOCUMENT_DAMAGED', detail: string) {
    super(`${code}: ${detail}`)
    this.name = 'DocumentFormatError'
  }
}

export function assertReadable(manifest: Manifest): void {
  const major = Number.parseInt(String(manifest.version), 10)
  const unknown = (Array.isArray(manifest.requires) ? manifest.requires : []).filter(
    (feature) => !FEATURES.includes(feature)
  )
  if (major > 2 || unknown.length > 0) {
    const reason = unknown.length > 0 ? `needs ${unknown.join(', ')}` : `format ${manifest.version}`
    throw new DocumentFormatError(
      'DOCUMENT_TOO_NEW',
      `This document was saved by a newer version of Dynadoc (${reason}).`
    )
  }
  if (major !== 2) {
    throw new DocumentFormatError('DOCUMENT_DAMAGED', 'The version of this document is missing.')
  }
}

// eslint-disable-next-line no-control-regex -- control characters are what it refuses
const FORBIDDEN_NAME = /[/\\\u0000-\u001f]/

/** The path of each item, from the names and parents of the tree. */
export function pathsOf(tree: Tree): Map<string, string> {
  const items = Array.isArray(tree?.items) ? tree.items : []
  const byId = new Map(items.map((item) => [item.id, item]))
  if (byId.size !== items.length) {
    throw new DocumentFormatError('DOCUMENT_DAMAGED', 'Two items have the same ID.')
  }
  const paths = new Map<string, string>()
  const resolve = (item: TreeItem, open: Set<string>): string => {
    const known = paths.get(item.id)
    if (known !== undefined) return known
    const { name } = item
    if (typeof name !== 'string' || !name || name === '.' || name === '..') {
      throw new DocumentFormatError('DOCUMENT_DAMAGED', 'An item has no valid name.')
    }
    if (FORBIDDEN_NAME.test(name) || name.toLowerCase() === STATE_FOLDER) {
      throw new DocumentFormatError('DOCUMENT_DAMAGED', `This name is not allowed: ${name}`)
    }
    let full = name
    if (item.parent) {
      const parent = byId.get(item.parent)
      if (!parent || parent.kind !== 'folder' || open.has(item.id)) {
        throw new DocumentFormatError('DOCUMENT_DAMAGED', `The folder of "${name}" is missing.`)
      }
      full = `${resolve(parent, new Set(open).add(item.id))}/${name}`
    }
    paths.set(item.id, full)
    return full
  }
  for (const item of items) resolve(item, new Set())
  return paths
}

export const NOTICE_HTML = `<h1>Please update Dynadoc</h1>
<p>This document uses a newer file format. Your version of Dynadoc cannot show it yet. Its content is safe.</p>
<p>Update Dynadoc, then open this file again: https://github.com/dynadoc/dynadoc/releases</p>
<p>To read it without Dynadoc, unzip this file. The texts are in the "content" folder, the images in "media", and "tree.json" gives the name of each part.</p>
`
