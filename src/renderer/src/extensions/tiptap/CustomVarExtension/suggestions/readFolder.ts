/**
 * Reads the documents of a folder for the variable suggestions: their HTML and
 * the variables they already have. Nothing is written.
 */
import { nodeApi } from '../../../../utils/shims/node'
import Utils from '../../../../utils/Utils'

export type FolderDocument = {
  /** What opens the document: its index.html, or its .xddoc file. */
  path: string
  name: string
  html: string
  variableNames: string[]
  variableValues: string[]
}

export type FolderReadOptions = {
  recursive: boolean
  signal: AbortSignal
  /** Packed documents open in a tab: their folder has the latest text. */
  openPacked: Map<string, string>
  onDocument: (document: FolderDocument) => void
  onProgress: (read: number, total: number) => void
}

export type FolderReadResult = {
  /** Documents that could not be read, protected ones included. */
  unread: number
  /** The folder has more documents than one scan reads. */
  truncated: boolean
}

export const MAX_DOCUMENTS = 500
const MAX_FOLDERS = 5000
const MAX_HTML_LENGTH = 10 * 1024 * 1024
const PARALLEL_READS = 6
const VARS_FILE = 'vars.json'
const CONFIG_FILE = `${Utils.MAIN_DOCUMENT_FILE_NAME}.${Utils.DOCUMENT_CONFIG_FILE}`

type Entry = { name: string; path: string; isFolder: boolean }
type Found = { path: string; name: string; folder?: string; hasVars?: boolean }

const isUuid = (name: string): boolean =>
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(name)

/** One spelling for a path, to compare them. */
export const pathKey = (path: string): string => path.replace(/\\/g, '/')

/** Node gives entries with methods, the bridge plain ones with `is_dir`. */
async function listFolder(folder: string): Promise<Entry[]> {
  const entries = (await nodeApi.fsPromises.readdir(folder, { withFileTypes: true })) as Array<{
    name?: string
    path?: string
    is_dir?: boolean
    isDirectory?: () => boolean
  }>
  return entries.flatMap((entry) => {
    if (!entry?.name) return []
    const isFolder =
      typeof entry.isDirectory === 'function' ? entry.isDirectory() : entry.is_dir === true
    return { name: entry.name, path: nodeApi.path.join(folder, entry.name), isFolder }
  })
}

/** Calls `run` on every item, a few at a time, until aborted. */
async function forEachParallel<T>(
  items: T[],
  signal: AbortSignal,
  run: (item: T) => Promise<void>
): Promise<void> {
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      signal.throwIfAborted()
      await run(items[next++])
    }
  }
  await Promise.all(Array.from({ length: PARALLEL_READS }, worker))
  signal.throwIfAborted()
}

async function findDocuments(
  root: string,
  recursive: boolean,
  signal: AbortSignal
): Promise<{ found: Found[] } & FolderReadResult> {
  const found: Found[] = []
  let unread = 0
  let visited = 0
  let truncated = false
  let level = [root]
  for (let depth = 0; level.length; depth += 1) {
    const next: string[] = []
    await forEachParallel(level, signal, async (folder) => {
      if (found.length >= MAX_DOCUMENTS || visited >= MAX_FOLDERS) {
        truncated = true
        return
      }
      visited += 1
      let entries: Entry[]
      try {
        entries = await listFolder(folder)
      } catch (error) {
        // The folder that was asked for must answer; one inside it may not.
        if (folder === root) throw error
        unread += 1
        return
      }
      const has = (name: string): boolean =>
        entries.some((entry) => !entry.isFolder && entry.name === name)
      // Without its config file, an index.html is a web page and opens as code.
      if (has(Utils.MAIN_DOCUMENT_FILE) && has(CONFIG_FILE)) {
        found.push({
          path: nodeApi.path.join(folder, Utils.MAIN_DOCUMENT_FILE),
          name: nodeApi.path.basename(folder),
          folder,
          hasVars: has(VARS_FILE)
        })
        return
      }
      // On the drive a document is in `<uuid>/<name>/`: the uuid is no level.
      const goesDeeper = recursive || depth === 0 || isUuid(nodeApi.path.basename(folder))
      for (const { name, path, isFolder } of entries) {
        const extension = nodeApi.path.extname(name).toLowerCase()
        if (isFolder) {
          if (goesDeeper && !name.startsWith('.') && name !== 'node_modules') next.push(path)
        } else if (extension === Utils.DYNADOC_EXTENSIONS.default) {
          found.push({ path, name: nodeApi.path.basename(name, nodeApi.path.extname(name)) })
        } else if (extension === Utils.DYNADOC_EXTENSIONS.secured) {
          unread += 1
        }
      }
    })
    level = next
  }
  if (found.length > MAX_DOCUMENTS) truncated = true
  // Reads end in any order; the list must not depend on it.
  found.sort((a, b) => (a.path < b.path ? -1 : 1))
  return { found: found.slice(0, MAX_DOCUMENTS), unread, truncated }
}

async function readDocument(
  { path, folder, hasVars }: Found,
  openPacked: Map<string, string>
): Promise<{ html: string; vars: string }> {
  const read = async (file: string): Promise<string> => {
    // On the web, readFile may answer with what the session read earlier.
    const { readFileUncached, readFile } = nodeApi.fsPromises
    return String((await (readFileUncached ?? readFile)(file, 'utf-8')) ?? '')
  }
  if (folder) {
    return {
      html: await read(path),
      vars: hasVars ? await read(nodeApi.path.join(folder, VARS_FILE)) : ''
    }
  }
  const unpacked = openPacked.get(pathKey(path))
  if (unpacked) {
    return {
      html: await read(nodeApi.path.join(unpacked, Utils.MAIN_DOCUMENT_FILE)),
      vars: await read(nodeApi.path.join(unpacked, VARS_FILE)).catch(() => '')
    }
  }
  if (!window.api.readPackedDocument) throw new Error('Packed documents are read on desktop only')
  return window.api.readPackedDocument(path)
}

/** The names and the plain values in a vars.json. */
export function readVariables(vars: Record<string, unknown>): {
  names: string[]
  values: string[]
} {
  const names: string[] = []
  const values: string[] = []
  for (const [key, entry] of Object.entries(vars)) {
    const { name, aliases, value } = (entry ?? {}) as {
      name?: unknown
      aliases?: unknown
      value?: unknown
    }
    names.push(String(name || key))
    if (Array.isArray(aliases)) names.push(...aliases.map(String))
    const plain = typeof entry === 'object' ? value : entry
    if (typeof plain === 'string' || typeof plain === 'number') values.push(String(plain))
  }
  return { names, values }
}

export async function readFolder(
  root: string,
  { recursive, signal, openPacked, onDocument, onProgress }: FolderReadOptions
): Promise<FolderReadResult> {
  const { found, truncated, ...rest } = await findDocuments(root, recursive, signal)
  let { unread } = rest
  let read = 0
  onProgress(0, found.length)
  await forEachParallel(found, signal, async (document) => {
    try {
      const { html, vars } = await readDocument(document, openPacked)
      if (html.length > MAX_HTML_LENGTH) throw new Error('Too large to scan')
      const { names, values } = readVariables(vars ? JSON.parse(vars) : {})
      if (signal.aborted) return
      onDocument({
        path: document.path,
        name: document.name,
        html,
        variableNames: names,
        variableValues: values
      })
    } catch (error) {
      console.warn('[variable suggestions] document not read', document.path, error)
      unread += 1
    }
    read += 1
    onProgress(read, found.length)
  })
  return { unread, truncated }
}

type OpenDocument = {
  path?: string | null
  cachePath?: string | null
  isUnsavedDocument: () => boolean
}

/** The folder a document is kept in with others; '' when it has none yet. */
export function folderOfDocument(document: OpenDocument, isDesktop: boolean): string {
  const { dirname, basename } = nodeApi.path
  const path = document.path || ''
  if (!path || path.startsWith('share-cache/')) return ''
  if (isDesktop && document.isUnsavedDocument()) return ''
  const isMainFile = basename(path) === Utils.MAIN_DOCUMENT_FILE
  let folder = dirname(isMainFile ? dirname(path) : path)
  if (isUuid(basename(folder))) folder = dirname(folder)
  return folder === '.' ? '' : folder
}
