import { createHash, randomBytes } from 'crypto'
import fsp from 'fs/promises'
import path from 'path'
import { crc32 } from 'zlib'
import {
  FEATURES,
  FORMAT_NAME,
  FORMAT_VERSION,
  MANIFEST_PART,
  MIMETYPE,
  NOTICE_HTML,
  NOTICE_PART,
  PART_FOLDERS,
  STATE_FOLDER,
  TREE_PART,
  extensionOf,
  kindOf,
  partExtension,
  pathsOf,
  type ItemKind,
  type Manifest,
  type Tree,
  type TreeItem
} from './format'
import { convertibleText, toPortableLinks } from './links'
import { splitText } from './splitText'
import { extraFolder, readState, stampOf, type KnownFile, type WorkingState } from './state'
import { openDocument, type OpenedDocument } from './read'
import { ZipWriter } from './zip'

export type PackRules = {
  /** Files and folders of the working copy that are not part of the document. */
  isExcluded: (name: string) => boolean
  /** Extensions that compressing again would only slow down. */
  isCompressed: (extension: string) => boolean
  savedBy?: string
}

type Source = { full: string; path: string; name: string; parent: string }

/** Read whole below this. Larger ones (videos) are streamed. */
const IN_MEMORY = 64 * 1024 * 1024
/** Above this, a text is kept as a plain file: its links are not converted. */
const LARGEST_TEXT = 256 * 1024 * 1024
/** A file changed this recently can change again without a new date. */
const SETTLED_AFTER_MS = 2000

const newId = (): string => `n_${randomBytes(8).toString('hex')}`
const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex')

async function listFolder(
  root: string,
  isLeftOut: (full: string, name: string) => boolean
): Promise<{ files: Source[]; folders: Source[] }> {
  const files: Source[] = []
  const folders: Source[] = []
  const walk = async (folder: string, parent: string): Promise<void> => {
    const items = await fsp.readdir(folder, { withFileTypes: true })
    items.sort((a, b) => (a.name < b.name ? -1 : 1))
    for (const item of items) {
      const full = path.join(folder, item.name)
      if (isLeftOut(full, item.name)) continue
      const relative = parent ? `${parent}/${item.name}` : item.name
      const source = { full, path: relative, name: item.name, parent }
      if (item.isDirectory()) {
        folders.push(source)
        await walk(full, relative)
      } else if (item.isFile()) {
        files.push(source)
      }
    }
  }
  await walk(root, '')
  return { files, folders }
}

const isText = (kind: ItemKind): boolean => kind === 'text' || kind === 'data'

/** The pieces of a text as they go in the file, or null for any other content. */
function portableText(kind: ItemKind, data: Buffer, root: string): string[] | null {
  if (!isText(kind)) return null
  const linkKind = kind === 'data' ? 'json' : 'html'
  const text = convertibleText(data, linkKind)
  if (text === null) return null
  const portable = toPortableLinks(text, root, linkKind)
  return kind === 'text' ? splitText(portable) : [portable]
}

/** Archives whose parts can be copied: the one being replaced, then the last one. */
async function openPrevious(paths: string[]): Promise<OpenedDocument[]> {
  const opened: OpenedDocument[] = []
  for (const filePath of new Set(paths.filter(Boolean))) {
    const document = await openDocument(filePath).catch(() => null)
    if (document) opened.push(document)
  }
  return opened
}

/** Finds the item that has this content in a previous archive. */
function findUnchanged(
  previous: OpenedDocument[],
  id: string,
  hash: string,
  kind: ItemKind
): { from: OpenedDocument; item: TreeItem } | null {
  for (const from of previous) {
    const item = from.items.get(id)
    if (
      item?.hash === hash &&
      item.kind === kind &&
      item.parts?.every((part) => from.zip.entries.has(part))
    ) {
      return { from, item }
    }
  }
  return null
}

/** Whether a part really has this content: another tool may have edited it. */
function hasContent(document: OpenedDocument, part: string, content: Buffer): boolean {
  const entry = document.zip.entries.get(part)
  return entry?.uncompressedSize === content.length && entry.crc32 === crc32(content)
}

async function documentId(root: string, state: WorkingState | null): Promise<string> {
  try {
    // A copy gets its own ID there, so it comes before the one remembered.
    const info = JSON.parse(await fsp.readFile(path.join(root, 'index.info.json'), 'utf-8'))
    if (typeof info?.uuid === 'string' && info.uuid) return info.uuid
  } catch {
    // no information file yet
  }
  const known = state?.manifest?.id
  return typeof known === 'string' && known ? known : newId()
}

/**
 * Writes the document in `root` to `partial`. `target` is the user's file, only
 * read here: the caller renames `partial` over it, then keeps the state returned.
 */
export async function packDocument(
  root: string,
  partial: string,
  target: string,
  rules: PackRules
): Promise<WorkingState> {
  const startedAt = Date.now()
  const folder = path.resolve(root)
  const outputs = new Set([path.resolve(partial), path.resolve(target)])
  const { files, folders } = await listFolder(
    folder,
    (full, name) => name === STATE_FOLDER || outputs.has(full) || rules.isExcluded(name)
  )
  const saved = await readState(folder)
  // Links are written with the path of the folder: a moved folder is read again.
  const isSameRoot = saved?.root === folder
  const previous = await openPrevious([target, saved?.archive ?? ''])
  // Only the archive this folder was last read from or written to can be
  // copied without looking at the content again.
  const isKnownArchive =
    Boolean(saved?.archiveStamp) && (await stampOf(saved!.archive)) === saved!.archiveStamp
  const trusted = isKnownArchive
    ? previous.filter((document) => document.filePath === saved!.archive)
    : []
  const next: WorkingState = { ...saved, root: folder, archive: target, files: {}, folders: {} }
  const usedIds = new Set<string>()
  const claim = (id: string | undefined): string => {
    const chosen = id && !usedIds.has(id) ? id : newId()
    usedIds.add(chosen)
    return chosen
  }
  // Without a state (a document packed by another tool), IDs come from the file.
  const inTarget = saved || !previous[0] ? new Map<string, string>() : previous[0].idByPath

  const zip = await ZipWriter.create(partial)
  try {
    await zip.addBuffer('mimetype', Buffer.from(MIMETYPE), false)
    const items: TreeItem[] = []
    const folderIds = new Map<string, string>()
    for (const source of folders) {
      const known = saved?.folders[source.path]
      const id = claim(known?.id ?? inTarget.get(source.path))
      folderIds.set(source.path, id)
      next.folders[source.path] = { ...known, id }
      const parent = folderIds.get(source.parent)
      items.push({
        ...known?.other,
        id,
        name: source.name,
        kind: 'folder',
        ...(parent && { parent })
      })
    }

    // A renamed file keeps its ID: it has the content of one that disappeared.
    const present = new Set(files.map((source) => source.path))
    const gone = Object.entries(saved?.files ?? {}).filter(([known]) => !present.has(known))
    const renamedFrom = (hash: string): KnownFile | undefined => {
      const at = gone.findIndex(([, file]) => file.hash === hash)
      return at < 0 ? undefined : gone.splice(at, 1)[0][1]
    }

    for (const source of files) {
      const stats = await fsp.stat(source.full)
      const known = saved?.files[source.path]
      const named = kindOf(source.name)
      const kind = isText(named) && stats.size > LARGEST_TEXT ? 'file' : named
      const isUntouched =
        isSameRoot && known && known.size === stats.size && known.mtimeMs === stats.mtimeMs
      let file = known
      let parts: string[] = []
      let size = 0
      let hash = isUntouched ? known.hash : ''
      const unchanged = hash ? findUnchanged(trusted, known!.id, hash, kind) : null

      const copyParts = async (found: NonNullable<typeof unchanged>): Promise<void> => {
        parts = found.item.parts!
        size = found.item.size ?? 0
        for (const part of parts) if (!zip.has(part)) await zip.addFrom(found.from.zip, part)
      }
      const finishItem = (id: string): void => {
        const parent = folderIds.get(source.parent)
        items.push({
          ...file?.other,
          id,
          name: source.name,
          kind,
          ...(parent && { parent }),
          parts,
          size,
          hash
        })
        next.files[source.path] = {
          id,
          size: stats.size,
          // Not trusted next time when the file may still be changing.
          mtimeMs: stats.mtimeMs < startedAt - SETTLED_AFTER_MS ? stats.mtimeMs : -1,
          hash,
          ...(file?.other && { other: file.other })
        }
      }

      if (unchanged) {
        await copyParts(unchanged)
        finishItem(claim(known!.id))
        continue
      }

      const extension = partExtension(source.name)
      const compress = !rules.isCompressed(extensionOf(source.name))
      if (stats.size > IN_MEMORY && !isText(kind)) {
        const id = claim(file?.id ?? inTarget.get(source.path))
        const part = `${PART_FOLDERS[kind]}/${id}${extension}`
        ;({ size, hash } = await zip.addFile(part, source.full, compress))
        parts = [part]
        finishItem(id)
        continue
      }

      const data = await fsp.readFile(source.full)
      const pieces = portableText(kind, data, folder)
      const contents = pieces ? pieces.map((piece) => Buffer.from(piece, 'utf-8')) : [data]
      size = contents.reduce((total, content) => total + content.length, 0)
      hash = sha256(contents.length > 1 ? Buffer.concat(contents) : contents[0])
      file ??= renamedFrom(hash)
      const id = claim(file?.id ?? inTarget.get(source.path))
      const same = findUnchanged(previous, id, hash, kind)
      const isSame =
        same?.item.parts?.length === contents.length &&
        same.item.parts.every((part, index) => hasContent(same.from, part, contents[index]))
      if (same && isSame) {
        await copyParts(same)
      } else if (contents.length > 1) {
        // Named by content, so that the pieces that did not change are copied.
        for (const content of contents) {
          const part = `${PART_FOLDERS[kind]}/${id}/${sha256(content).slice(0, 24)}${extension}`
          parts.push(part)
          if (zip.has(part)) continue
          const from = previous.find((document) => hasContent(document, part, content))
          if (from) await zip.addFrom(from.zip, part)
          else await zip.addBuffer(part, content, compress)
        }
      } else {
        // The same image used twice is stored once.
        const name = kind === 'media' ? hash.slice(0, 32) : id
        parts = [`${PART_FOLDERS[kind]}/${name}${extension}`]
        if (!zip.has(parts[0])) await zip.addBuffer(parts[0], contents[0], compress)
      }
      finishItem(id)
    }

    await addExtraParts(zip, extraFolder(folder), rules)

    const tree: Tree = { ...saved?.tree, items }
    pathsOf(tree) // Never write a file this version would refuse.
    const main = items.find((item) => !item.parent && item.name === 'index.html')
    const manifest: Manifest = {
      ...saved?.manifest,
      format: FORMAT_NAME,
      version: FORMAT_VERSION,
      id: await documentId(folder, saved),
      requires: FEATURES,
      ...(main && { main: main.id }),
      ...(rules.savedBy && { savedBy: rules.savedBy })
    }
    const json = (value: unknown): Buffer => Buffer.from(`${JSON.stringify(value, null, 1)}\n`)
    await zip.addBuffer(TREE_PART, json(tree), true)
    await zip.addBuffer(MANIFEST_PART, json(manifest), true)
    await zip.addBuffer(NOTICE_PART, Buffer.from(NOTICE_HTML), true)
    await zip.finish()
    next.manifest = { ...saved?.manifest, id: manifest.id }
  } finally {
    await zip.close()
    for (const document of previous) await document.zip.close()
  }
  return next
}

async function addExtraParts(zip: ZipWriter, folder: string, rules: PackRules): Promise<void> {
  const { files } = await listFolder(folder, () => false).catch(() => ({ files: [] as Source[] }))
  for (const { full, path: name } of files) {
    if (!zip.has(name)) await zip.addFile(name, full, !rules.isCompressed(extensionOf(name)))
  }
}
