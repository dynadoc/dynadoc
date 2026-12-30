import { createHash, randomBytes } from 'crypto'
import fs from 'fs'
import fsp from 'fs/promises'
import path from 'path'
import { crc32 } from 'zlib'
import {
  FORMAT_NAME,
  FORMAT_VERSION,
  HISTORY_FOLDER,
  HISTORY_PART,
  MANIFEST_PART,
  MIMETYPE,
  PART_FOLDERS,
  POLICY_PART,
  STATE_FOLDER,
  TREE_PART,
  extensionOf,
  isSimple,
  kindOf,
  partExtension,
  pathsOf,
  type ContentItem,
  type ItemKind,
  type KeptVersion,
  type Manifest,
  type Piece,
  type Policy,
  type SimpleKind,
  type Tree,
  type TreeItem
} from './format'
import {
  parseFields,
  protectedPart,
  readJsonFile,
  requirementOf,
  sha256,
  sideFile,
  splitSettings,
  toPieces,
  toPortableJson,
  without,
  type Place
} from './content'
import { convertibleText, ItemLinks, toPortableLinks } from './links'
import { contentPart, openDocument, readContentItem, type OpenedDocument } from './read'
import { extraFolder, readState, stampOf, type KnownFile, type WorkingState } from './state'
import { ZipWriter } from './zip'

export type PackRules = {
  /** Files and folders of the working copy that are not part of the document. */
  isExcluded: (name: string) => boolean
  /** Extensions that compressing again would only slow down. */
  isCompressed: (extension: string) => boolean
  savedBy?: string
}

type Source = {
  full: string
  path: string
  name: string
  parent: string
  size: number
  mtimeMs: number
}
type Sides = Partial<Record<'info' | 'settings', string>>

/** Read whole below this. Larger ones (videos) are streamed. */
const IN_MEMORY = 64 * 1024 * 1024
/** Above this, a text is kept as a plain file: its links are not converted. */
const LARGEST_TEXT = 256 * 1024 * 1024
/** A file changed this recently can change again without a new date. */
const SETTLED_AFTER_MS = 2000

const newId = (): string => `n_${randomBytes(8).toString('hex')}`
const json = (value: unknown): Buffer => Buffer.from(`${JSON.stringify(value, null, 1)}\n`)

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
      const source = { full, path: relative, name: item.name, parent, size: 0, mtimeMs: 0 }
      if (item.isDirectory()) {
        folders.push(source)
        await walk(full, relative)
      } else if (item.isFile()) {
        const { size, mtimeMs } = await fsp.stat(full)
        files.push({ ...source, size, mtimeMs })
      }
    }
  }
  await walk(root, '')
  return { files, folders }
}

const listIfThere = async (folder: string): Promise<Source[]> =>
  (await listFolder(folder, () => false).catch(() => ({ files: [] }))).files

/** Archives whose parts can be copied: the one being replaced, then the last one. */
async function openPrevious(paths: string[]): Promise<OpenedDocument[]> {
  const opened: OpenedDocument[] = []
  for (const filePath of new Set(paths.filter(Boolean))) {
    const document = await openDocument(filePath).catch(() => null)
    if (document) opened.push(document)
  }
  return opened
}

/** Whether a part really has this content: another tool may have edited it. */
function hasContent(document: OpenedDocument, part: string, content: Buffer): boolean {
  const entry = document.zip.entries.get(part)
  return entry?.uncompressedSize === content.length && entry.crc32 === crc32(content)
}

async function hashOfFile(full: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of fs.createReadStream(full)) hash.update(chunk)
  return hash.digest('hex')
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
 * Takes the "Report.info.json" and "Report.config.json" of each text out of
 * `files`: they go in the item of the text. Others stay ordinary files.
 */
async function takeSideFiles(
  files: Source[]
): Promise<{ rest: Source[]; sides: Map<string, Sides> }> {
  const texts = new Set(
    files
      .filter(({ name, size }) => kindOf(name) === 'text' && size <= LARGEST_TEXT)
      .map((f) => f.path)
  )
  const sides = new Map<string, Sides>()
  const rest: Source[] = []
  for (const source of files) {
    const found = sideFile(source.name)
    const base = found && (source.parent ? `${source.parent}/${found.base}` : found.base)
    const owner = [`${base}.html`, `${base}.htm`].find((name) => texts.has(name))
    const text = found && owner ? convertibleText(await fsp.readFile(source.full), 'json') : null
    if (found && owner && text && parseFields(text)) {
      sides.set(owner, { ...sides.get(owner), [found.side]: text })
    } else rest.push(source)
  }
  return { rest, sides }
}

/** Gives each folder and file its ID: the one it had, also when it was renamed. */
function giveIds(
  files: Source[],
  folders: Source[],
  saved: WorkingState | null,
  inTarget: ReadonlyMap<string, string>
): Map<string, string> {
  const used = new Set<string>()
  const ids = new Map<string, string>()
  const give = (source: Source, id: string | undefined): void => {
    const chosen = id && !used.has(id) ? id : newId()
    used.add(chosen)
    ids.set(source.path, chosen)
  }
  for (const folder of folders) {
    give(folder, saved?.folders[folder.path]?.id ?? inTarget.get(folder.path))
  }
  const added: Source[] = []
  for (const file of files) {
    const id = saved?.files[file.path]?.id ?? inTarget.get(file.path)
    if (id) give(file, id)
    else added.push(file)
  }
  const present = new Set(files.map((file) => file.path))
  const gone = Object.entries(saved?.files ?? {}).filter(([name]) => !present.has(name))
  for (const file of added) {
    // Renaming changes neither the size nor the date.
    const at = gone.findIndex(
      ([name, known]) =>
        known.mtimeMs === file.mtimeMs &&
        known.size === file.size &&
        extensionOf(name) === extensionOf(file.name)
    )
    give(file, at < 0 ? undefined : gone.splice(at, 1)[0][1].id)
  }
  return ids
}

/** Writes the parts, copying from the previous archives what did not change. */
class PartWriter {
  constructor(
    readonly zip: ZipWriter,
    private readonly previous: OpenedDocument[],
    private readonly rules: PackRules
  ) {}

  async add(part: string, content: Buffer): Promise<Piece> {
    if (!this.zip.has(part)) {
      const from = this.previous.find((document) => hasContent(document, part, content))
      if (from) await this.zip.addFrom(from.zip, part)
      else await this.zip.addBuffer(part, content, !this.rules.isCompressed(extensionOf(part)))
    }
    return { part, size: content.length, hash: sha256(content) }
  }

  /** Named by content, so that the pieces that did not change are copied. */
  addNamed(folder: string, content: Buffer, extension: string): Promise<Piece> {
    return this.add(`${folder}/${sha256(content).slice(0, 24)}${extension}`, content)
  }

  async addFile(part: string, full: string): Promise<Piece> {
    const compress = !this.rules.isCompressed(extensionOf(part))
    return { part, ...(await this.zip.addFile(part, full, compress)) }
  }

  /** False when one of them is not in `from`: nothing was written then. */
  async copy(from: OpenedDocument, parts: string[]): Promise<boolean> {
    if (!parts.every((part) => from.zip.entries.has(part))) return false
    for (const part of parts) if (!this.zip.has(part)) await this.zip.addFrom(from.zip, part)
    return true
  }
}

const partsOf = ({ pieces, changes, protected: passages = [] }: ContentItem): string[] => [
  ...pieces.map(({ part }) => part),
  ...(changes ? [changes.part] : []),
  ...passages.map(protectedPart)
]

/** What a text, a sheet or a canvas is made of, without its settings. */
async function packContent(
  writer: PartWriter,
  id: string,
  source: Source,
  data: Buffer,
  place: Place
): Promise<ContentItem | null> {
  const folder = `content/${id}`
  if (kindOf(source.name) === 'text') {
    const { pieces, passages } = toPieces(data, place)
    const content: ContentItem = { type: 'text', pieces: [] }
    for (const piece of pieces) {
      content.pieces.push(await writer.addNamed(folder, piece, partExtension(source.name)))
    }
    for (const [passage, value] of passages) await writer.add(protectedPart(passage), value)
    if (passages.size > 0) content.protected = [...passages.keys()]
    return content
  }
  const { kind, canvas } = readJsonFile(data)
  if (kind === 'sheet') {
    return { type: 'sheet', pieces: [await writer.addNamed(folder, data, '.yjs')] }
  }
  if (!canvas) return null
  const { state, changes, data: other } = canvas
  return {
    type: 'canvas',
    pieces: state ? [await writer.addNamed(folder, state, '.yjs')] : [],
    ...(changes.length > 0 && {
      changes: await writer.add(`changes/${id}.json`, Buffer.from(JSON.stringify(changes)))
    }),
    ...(Object.keys(other).length > 0 && { data: other })
  }
}

async function packSimple(
  writer: PartWriter,
  id: string,
  source: Source,
  kind: SimpleKind,
  data: Buffer | null,
  place: Place
): Promise<Piece> {
  const extension = partExtension(source.name)
  if (!data) return writer.addFile(`${PART_FOLDERS[kind]}/${id}${extension}`, source.full)
  // The same image used twice is stored once.
  if (kind === 'media') {
    return writer.add(`${PART_FOLDERS.media}/${sha256(data).slice(0, 32)}${extension}`, data)
  }
  const content = kind === 'data' ? toPortableJson(data, place) : data
  return writer.add(`${PART_FOLDERS[kind]}/${id}${extension}`, content)
}

/** The versions the user chose to keep. Null when there are none. */
async function packHistory(writer: PartWriter, root: string, place: Place): Promise<KeptVersion[]> {
  const versions: KeptVersion[] = []
  for (const source of await listIfThere(path.join(root, HISTORY_FOLDER))) {
    const extension = partExtension(source.name)
    if (source.size > IN_MEMORY) {
      const part = `history/${(await hashOfFile(source.full)).slice(0, 24)}${extension}`
      if (writer.zip.has(part)) continue
      const piece = await writer.addFile(part, source.full)
      versions.push({ path: source.path, kind: 'file', pieces: [piece] })
      continue
    }
    const data = await fsp.readFile(source.full)
    if (kindOf(source.name) !== 'text') {
      const piece = await writer.addNamed('history', data, extension)
      versions.push({ path: source.path, kind: 'file', pieces: [piece] })
      continue
    }
    const { pieces, passages } = toPieces(data, place)
    const version: KeptVersion = { path: source.path, kind: 'text', pieces: [] }
    for (const piece of pieces) {
      version.pieces.push(await writer.addNamed('history', piece, extension))
    }
    for (const [passage, value] of passages) await writer.add(protectedPart(passage), value)
    if (passages.size > 0) version.protected = [...passages.keys()]
    versions.push(version)
  }
  return versions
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
  const listed = await listFolder(
    folder,
    (full, name) =>
      name === STATE_FOLDER ||
      name === HISTORY_FOLDER ||
      outputs.has(full) ||
      rules.isExcluded(name)
  )
  const { rest: files, sides } = await takeSideFiles(listed.files)
  const { folders } = listed
  const saved = await readState(folder)
  const previous = await openPrevious([target, saved?.archive ?? ''])
  // Without a state (a document packed by another tool), IDs come from the file.
  const inTarget = saved || !previous[0] ? new Map<string, string>() : previous[0].idByPath
  const ids = giveIds(files, folders, saved, inTarget)

  const pathById = new Map(files.map((source) => [ids.get(source.path)!, source.path]))
  const place: Place = { root: folder, links: new ItemLinks(pathById) }
  const links = linksKey(pathById)
  // Only the archive this folder was last read from or written to can be copied
  // without looking at the content again, and only if links are still the same.
  const isKnownArchive =
    saved?.root === folder &&
    saved.links === links &&
    Boolean(saved.archiveStamp) &&
    (await stampOf(saved.archive)) === saved.archiveStamp
  const trusted = isKnownArchive
    ? previous.find((document) => document.filePath === saved.archive)
    : undefined

  const next: WorkingState = {
    ...saved,
    root: folder,
    archive: target,
    links,
    exportPaths: {},
    files: {},
    folders: {}
  }
  const zip = await ZipWriter.create(partial)
  try {
    await zip.addBuffer('mimetype', Buffer.from(MIMETYPE), false)
    const writer = new PartWriter(zip, previous, rules)
    const requires = new Set(['tree/1'])
    const policy: Policy = { ...saved?.policy, items: {} }
    const items: TreeItem[] = []

    const describe = (source: Source, kind: ItemKind, other?: KnownFile['other']): TreeItem => {
      const parent = ids.get(source.parent)
      return {
        ...other,
        id: ids.get(source.path)!,
        name: source.name,
        kind,
        ...(parent && { parent })
      }
    }

    for (const source of folders) {
      const { other } = saved?.folders[source.path] ?? {}
      items.push(describe(source, 'folder', other))
      next.folders[source.path] = { id: ids.get(source.path)!, ...(other && { other }) }
    }

    for (const source of files) {
      const id = ids.get(source.path)!
      const known = saved?.files[source.path]
      const { other, content: otherContent } = known ?? {}
      next.files[source.path] = {
        id,
        size: source.size,
        // Not trusted next time when the file may still be changing.
        mtimeMs: source.mtimeMs < startedAt - SETTLED_AFTER_MS ? source.mtimeMs : -1,
        ...(other && { other }),
        ...(otherContent && { content: otherContent })
      }

      const before =
        trusted && known?.size === source.size && known.mtimeMs === source.mtimeMs
          ? trusted.items.get(id)
          : undefined
      let content: ContentItem | null = null
      if (trusted && before && isSimple(before.kind)) {
        const { kind, part, size, hash } = before
        if (await writer.copy(trusted, [part!])) {
          items.push({ ...describe(source, kind, other), part, size, hash })
          continue
        }
      } else if (trusted && before) {
        content = await readContentItem(trusted.zip, before).catch(() => null)
        if (content && !(await writer.copy(trusted, partsOf(content)))) content = null
      }

      const named = kindOf(source.name)
      const mayBeContent = named === 'text' || named === 'data'
      const isStreamed = source.size > (mayBeContent ? LARGEST_TEXT : IN_MEMORY)
      const data = content || isStreamed ? null : await fsp.readFile(source.full)
      if (!content && mayBeContent && data) {
        content = await packContent(writer, id, source, data, place)
      }
      if (!content) {
        const kind = !isSimple(named) || (isStreamed && mayBeContent) ? 'file' : named
        const piece = await packSimple(writer, id, source, kind, data, place)
        items.push({ ...describe(source, kind, other), ...piece })
        continue
      }

      requires.add(requirementOf(content.type))
      if (content.changes) requires.add('changes/1')
      if (content.protected) requires.add('protected/1')
      const { type, pieces, protected: passages, changes, data: canvasData } = content
      const item: ContentItem = {
        ...otherContent,
        type,
        pieces,
        ...(passages && { protected: passages }),
        ...(changes && { changes }),
        ...(canvasData && { data: canvasData })
      }
      const { info, settings } = sides.get(source.path) ?? {}
      const readSide = (text: string): Record<string, unknown> =>
        parseFields(toPortableLinks(text, folder, 'json', place.links))!
      if (info) item.info = readSide(info)
      if (settings) {
        // Before the links: these paths are taken out, and kept on this computer.
        Object.assign(next.exportPaths!, splitSettings(parseFields(settings)!).exportPaths)
        const split = splitSettings(readSide(settings))
        item.settings = split.settings
        item.policy = true
        policy.items[id] = split.policy
        requires.add('policy/1')
      }
      await writer.add(contentPart(id), json(item))
      items.push(describe(source, type, other))
    }

    const versions = await packHistory(writer, folder, place)
    if (versions.length > 0) await writer.add(HISTORY_PART, json({ versions }))
    if (requires.has('policy/1')) await writer.add(POLICY_PART, json(policy))
    for (const { full, path: name } of await listIfThere(extraFolder(folder))) {
      if (!zip.has(name)) await writer.addFile(name, full)
    }

    const tree: Tree = { ...saved?.tree, items }
    pathsOf(tree) // Never write a file this version would refuse.
    const main = items.find((item) => !item.parent && item.name === 'index.html')
    const known = without(saved?.manifest ?? {}, 'uses')
    const manifest: Manifest = {
      ...known,
      format: FORMAT_NAME,
      version: FORMAT_VERSION,
      id: await documentId(folder, saved),
      requires: [...requires],
      ...(versions.length > 0 && { uses: ['history/1'] }),
      ...(main && { main: main.id }),
      ...(rules.savedBy && { savedBy: rules.savedBy })
    }
    await writer.add(TREE_PART, json(tree))
    await writer.add(MANIFEST_PART, json(manifest))
    await zip.finish()
    next.manifest = { ...known, id: manifest.id }
  } finally {
    await zip.close()
    for (const document of previous) await document.zip.close()
  }
  return next
}

/** Two documents with the same key have the same links for the same text. */
export const linksKey = (pathById: ReadonlyMap<string, string>): string =>
  sha256(Buffer.from(JSON.stringify([...pathById].sort(([a], [b]) => (a < b ? -1 : 1)))))
