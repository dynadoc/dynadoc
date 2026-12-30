/**
 * The names and rules of a Dynadoc document (`.xddoc`).
 * The specification is docs/FILE_FORMAT.md: change both together.
 */
import path from 'path'

export const MIMETYPE = 'application/vnd.dynadoc.document+zip'
export const FORMAT_NAME = 'dynadoc'
export const FORMAT_VERSION = '1.0'
const MAJOR_VERSION = 1

/** What this version understands. A file lists the ones it needs. */
export const FEATURES = [
  'tree/1',
  'text/1',
  'sheet/1',
  'canvas/1',
  'changes/1',
  'protected/1',
  'policy/1'
]

export const MANIFEST_PART = 'manifest.json'
export const TREE_PART = 'tree.json'
export const POLICY_PART = 'security/policy.json'
export const HISTORY_PART = 'history/index.json'

/** Private folder of a working copy: item IDs, and parts of other apps. */
export const STATE_FOLDER = '.dynadoc'
/** Folder of a working copy with the versions the user chose to keep. */
export const HISTORY_FOLDER = '.ddoc-history'

/** Described by `content/<id>/item.json`. */
export type ContentKind = 'text' | 'sheet' | 'canvas'
/** One part, named in the tree. */
export type SimpleKind = 'data' | 'media' | 'code' | 'file'
export type ItemKind = 'folder' | ContentKind | SimpleKind

export type Piece = { part: string; size?: number; hash?: string }

export type TreeItem = {
  id: string
  name: string
  kind: ItemKind
  /** ID of the folder that holds it. Absent at the top. */
  parent?: string
  /** The content of a data, media, code or file item. */
  part?: string
  size?: number
  /** SHA-256 of the part, in hexadecimal. */
  hash?: string
  [other: string]: unknown
}

/** `content/<id>/item.json`: what a text, a sheet or a canvas is made of. */
export type ContentItem = {
  type: ContentKind
  /** Read one after the other, they are the content. */
  pieces: Piece[]
  /** Text: the encrypted passages it refers to, in `protected/`. */
  protected?: string[]
  /** Canvas: the changes to apply after its pieces. */
  changes?: Piece
  /** Canvas: other fields of its file. */
  data?: Record<string, unknown>
  /** Text: what is known about it, and its settings. */
  info?: Record<string, unknown>
  settings?: Record<string, unknown>
  /** The rest of its settings is in `security/policy.json`. */
  policy?: boolean
  [other: string]: unknown
}

export type Policy = { items: Record<string, Record<string, unknown>>; [other: string]: unknown }

export type KeptVersion = {
  /** Path in the folder of versions. */
  path: string
  kind: 'text' | 'file'
  pieces: Piece[]
  protected?: string[]
}

export type Tree = { items: TreeItem[]; [other: string]: unknown }

export type Manifest = {
  format: string
  version: string
  id: string
  requires: string[]
  uses?: string[]
  main?: string
  savedBy?: string
  [other: string]: unknown
}

/** Folder of the file for the items that are one part. */
export const PART_FOLDERS: Record<SimpleKind, string> = {
  data: 'data',
  media: 'media',
  code: 'code',
  file: 'files'
}
export const isSimple = (kind: ItemKind): kind is SimpleKind => kind in PART_FOLDERS

/** Folders this version writes. Any other one belongs to another program. */
export const OWN_FOLDERS = new Set([
  ...Object.values(PART_FOLDERS),
  'content',
  'changes',
  'protected',
  'security',
  'history',
  'preview'
])

/** Settings that say who may do what. They are kept together, apart. */
export const POLICY_FIELDS = ['security', 'reviewSettings', 'restrictionRules', 'exports']

const KINDS: [ContentKind | SimpleKind, string][] = [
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
/** From its name. Some `.json` files are a sheet or a canvas: see content.ts. */
export const kindOf = (name: string): Exclude<ItemKind, 'folder'> =>
  KIND_OF.get(extensionOf(name)) ?? 'file'

/** An extension that is safe in the name of a part. */
export const partExtension = (name: string): string => {
  const extension = extensionOf(name)
  return /^\.[a-z0-9]{1,12}$/.test(extension) ? extension : '.bin'
}

/** The interface recognises the code at the start of the message. */
export class DocumentFormatError extends Error {
  constructor(code: 'DOCUMENT_UNKNOWN' | 'DOCUMENT_TOO_NEW' | 'DOCUMENT_DAMAGED', detail: string) {
    super(`${code}: ${detail}`)
    this.name = 'DocumentFormatError'
  }
}

export const damaged = (detail: string): DocumentFormatError =>
  new DocumentFormatError('DOCUMENT_DAMAGED', detail)

export function assertReadable(manifest: Manifest): void {
  const major = Number.parseInt(String(manifest.version), 10)
  const unknown = (Array.isArray(manifest.requires) ? manifest.requires : []).filter(
    (feature) => !FEATURES.includes(feature)
  )
  if (major > MAJOR_VERSION || unknown.length > 0) {
    const reason = unknown.length > 0 ? `needs ${unknown.join(', ')}` : `format ${manifest.version}`
    throw new DocumentFormatError(
      'DOCUMENT_TOO_NEW',
      `This document was saved by a newer version of Dynadoc (${reason}).`
    )
  }
  if (major !== MAJOR_VERSION) {
    throw damaged('The version of this document is missing.')
  }
}

/** IDs are used in the names of parts and in links. */
export const ID_PATTERN = '[A-Za-z0-9_-]{1,64}'
const VALID_ID = new RegExp(`^${ID_PATTERN}$`)

// eslint-disable-next-line no-control-regex -- control characters are what it refuses
const FORBIDDEN_NAME = /[/\\\u0000-\u001f]/

/** The path of each item, from the names and parents of the tree. */
export function pathsOf(tree: Tree): Map<string, string> {
  const items = Array.isArray(tree?.items) ? tree.items : []
  const byId = new Map(items.map((item) => [item.id, item]))
  if (byId.size !== items.length) {
    throw damaged('Two items have the same ID.')
  }
  for (const { id } of items) {
    if (!VALID_ID.test(id)) throw damaged('An item has no valid ID.')
  }
  const paths = new Map<string, string>()
  const resolve = (item: TreeItem, open: Set<string>): string => {
    const known = paths.get(item.id)
    if (known !== undefined) return known
    const { name } = item
    if (typeof name !== 'string' || !name || name === '.' || name === '..') {
      throw damaged('An item has no valid name.')
    }
    if (FORBIDDEN_NAME.test(name) || name.toLowerCase() === STATE_FOLDER) {
      throw damaged(`This name is not allowed: ${name}`)
    }
    let full = name
    if (item.parent) {
      const parent = byId.get(item.parent)
      if (!parent || parent.kind !== 'folder' || open.has(item.id)) {
        throw damaged(`The folder of "${name}" is missing.`)
      }
      full = `${resolve(parent, new Set(open).add(item.id))}/${name}`
    }
    paths.set(item.id, full)
    return full
  }
  for (const item of items) resolve(item, new Set())
  return paths
}
