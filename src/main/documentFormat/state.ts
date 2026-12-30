/**
 * What a working copy remembers about the file it goes with, in `.dynadoc/`:
 * the IDs of its items, and the parts this version does not know. Without it
 * everything still opens and saves; items then get new IDs.
 */
import fsp from 'fs/promises'
import path from 'path'
import { STATE_FOLDER, type ContentItem, type TreeItem } from './format'

export type KnownFile = {
  id: string
  size: number
  mtimeMs: number
  /** Fields of the item this version does not know. */
  other?: Record<string, unknown>
  /** The same, in its `item.json`. */
  content?: Record<string, unknown>
}

export type WorkingState = {
  root: string
  /** The file it was last unpacked from or packed into. */
  archive: string
  /** Its size and date then. When they differ, another program changed it. */
  archiveStamp?: string
  /** Changes with the paths of the items: texts have their IDs in links. */
  links?: string
  /** Where the user exported the document to, by record. */
  exportPaths?: Record<string, string>
  files: Record<string, KnownFile>
  folders: Record<string, { id: string; other?: Record<string, unknown> }>
  manifest?: Record<string, unknown>
  tree?: Record<string, unknown>
  policy?: Record<string, unknown>
}

/** IDs: nothing about the computer, so it may follow the folder. */
const SHARED = 'state.json'
/** Paths and dates of this computer. Useless, and private, anywhere else. */
const LOCAL = 'local.json'

type LocalState = Pick<
  WorkingState,
  'root' | 'archive' | 'archiveStamp' | 'links' | 'exportPaths'
> & {
  files: Record<string, [size: number, mtimeMs: number]>
}

const inState = (folder: string, name: string): string => path.join(folder, STATE_FOLDER, name)
export const extraFolder = (folder: string): string => inState(folder, 'extra')

/** Size and date of a file, or '' when it is not there. */
export async function stampOf(filePath: string): Promise<string> {
  const stats = await fsp.stat(filePath).catch(() => null)
  return stats ? `${stats.size}-${stats.mtimeMs}` : ''
}

async function readJson<T extends { files: unknown }>(filePath: string): Promise<T | null> {
  try {
    const value = JSON.parse(await fsp.readFile(filePath, 'utf-8'))
    return value?.files && typeof value.files === 'object' ? value : null
  } catch {
    return null
  }
}

export async function readState(folder: string): Promise<WorkingState | null> {
  const shared = await readJson<WorkingState>(inState(folder, SHARED))
  if (!shared?.folders) return null
  const local = await readJson<LocalState>(inState(folder, LOCAL))
  const files = Object.entries(shared.files).map(([name, file]) => {
    const [size, mtimeMs] = local?.files[name] ?? [-1, -1]
    return [name, { ...file, size, mtimeMs }] as const
  })
  return {
    ...shared,
    root: local?.root ?? '',
    archive: local?.archive ?? '',
    archiveStamp: local?.archiveStamp,
    links: local?.links,
    exportPaths: local?.exportPaths,
    files: Object.fromEntries(files)
  }
}

export async function writeState(folder: string, state: WorkingState): Promise<void> {
  const { root, archive, archiveStamp, links, exportPaths, files, ...rest } = state
  const ids: Record<string, Pick<KnownFile, 'id' | 'other' | 'content'>> = {}
  const local: LocalState = { root, archive, archiveStamp, links, exportPaths, files: {} }
  for (const [name, { size, mtimeMs, ...file }] of Object.entries(files)) {
    ids[name] = file
    local.files[name] = [size, mtimeMs]
  }
  // Removed first: dates that go with another file would hide a change.
  await fsp.rm(inState(folder, LOCAL), { force: true })
  await writeJson(inState(folder, SHARED), { ...rest, files: ids })
  await writeJson(inState(folder, LOCAL), local)
}

async function writeJson(target: string, value: unknown): Promise<void> {
  const partial = `${target}.${process.pid}-${Date.now().toString(36)}`
  await fsp.mkdir(path.dirname(target), { recursive: true })
  try {
    await fsp.writeFile(partial, JSON.stringify(value), 'utf-8')
    await fsp.rename(partial, target)
  } catch (error) {
    await fsp.rm(partial, { force: true }).catch(() => {})
    throw error
  }
}

const ITEM_FIELDS = ['id', 'name', 'kind', 'parent', 'part', 'size', 'hash']
const CONTENT_FIELDS = 'type pieces protected changes data info settings policy'.split(' ')

function otherThan(
  fields: Record<string, unknown>,
  known: string[]
): Record<string, unknown> | undefined {
  const other = Object.entries(fields).filter(([key]) => !known.includes(key))
  return other.length > 0 ? Object.fromEntries(other) : undefined
}

export const otherFields = (item: TreeItem): KnownFile['other'] => otherThan(item, ITEM_FIELDS)
export const otherContentFields = (content: ContentItem): KnownFile['content'] =>
  otherThan(content, CONTENT_FIELDS)
