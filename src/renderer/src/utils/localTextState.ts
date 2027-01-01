import { nodeApi } from './shims/node'

/**
 * Decides who is right when a document is opened: its file, or what this
 * computer kept from the last time.
 *
 * The editor keeps each text in IndexedDB (ProviderManager) and shows that copy
 * when there is one, whatever the file says. So a restored version, or a newer
 * copy received from someone else and saved over the old one, opened with the
 * previous text, and the next save wrote that text back.
 *
 * The file's size and date are remembered each time it is opened or saved. The
 * same ones later mean the local copy is as recent or more (unsaved edits);
 * different ones mean the file was replaced from outside and has to win.
 */

const KEY = 'ddoc.archive:'
const DELETE_TIMEOUT_MS = 3000
const UUID_PATTERN = /[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab0123][a-f0-9]{3}-[a-f0-9]{12}/i

async function signature(filePath: string): Promise<string> {
  try {
    const stat = await nodeApi.fsPromises.stat(filePath)
    const modified = stat.mtimeMs ?? new Date(stat.mtime).getTime()
    return `${stat.size}:${Math.round(modified)}`
  } catch {
    return ''
  }
}

/**
 * Which file a working folder, or a document uuid, belongs to.
 *
 * "Report.xddoc", "Report.sddoc" and "Report.docx" all lead to one folder, and
 * after Save As the editor goes on in the folder of the first file. Using what
 * is in there for the wrong file wrote the text of a sealed document, readable,
 * into the plain one. A copy of a document also has its uuid, which names its
 * tab, its versions and the text kept in IndexedDB.
 */
const FOLDER_OWNER = 'ddoc.folder:'
const UUID_OWNER = 'ddoc.uuidOwner:'
const OWN_UUID = 'ddoc.ownUuid:'
/** Owners that could not be stored: they still count until the app closes. */
const unsavedOwners = new Map<string, string>()

// "report" and "Report" are one folder on most desktop disks.
const folderKey = (folder: string): string => FOLDER_OWNER + folder.normalize('NFC').toLowerCase()

function ownerOf(key: string): string {
  return unsavedOwners.get(key) ?? localStorage.getItem(key) ?? ''
}

function setOwner(key: string, filePath: string): void {
  try {
    localStorage.setItem(key, filePath)
    unsavedOwners.delete(key)
  } catch {
    unsavedOwners.set(key, filePath)
  }
}

export function claimFolder(filePath: string, folder: string): void {
  setOwner(folderKey(folder), filePath)
}

/** The file a working folder was made from, a Word file for instance. */
export const fileOfFolder = (folder: string): string => ownerOf(folderKey(folder))

/** For a tab restored from a session that did not record owners yet. */
export function claimFolderIfFree(filePath: string, folder: string): void {
  if (!ownerOf(folderKey(folder))) claimFolder(filePath, folder)
}

/**
 * The folder to unpack `filePath` into: `usual`, unless it holds another file.
 * A separate one keeps the name, which the document's title comes from.
 */
export function workingFolderFor(filePath: string, usual: string, separate: string): string {
  const { basename } = nodeApi.path
  const { folder } = readKnownArchive(filePath)
  const isOwn = folder && ownerOf(folderKey(folder)) === filePath
  if (isOwn && basename(folder) === basename(usual)) return folder
  const owner = ownerOf(folderKey(usual))
  return !owner || owner === filePath ? usual : separate
}

async function isGone(filePath: string): Promise<boolean> {
  try {
    await nodeApi.fsPromises.stat(filePath)
    return false
  } catch (err) {
    // Any other failure says nothing about the file.
    return /ENOENT/.test(String((err as Error)?.message ?? err))
  }
}

/**
 * The uuid `filePath` goes by on this computer: the one it holds, unless that
 * is another file's. `isInherited`: that other file is gone (renamed, deleted),
 * and what was kept for it may not be what this one says.
 */
export async function uuidForFile(
  filePath: string,
  uuid: string,
  newUuid: string
): Promise<{ uuid: string; isInherited: boolean }> {
  const owner = ownerOf(UUID_OWNER + uuid)
  if (owner === filePath) return { uuid, isInherited: false }
  if (!owner || (await isGone(owner))) {
    setOwner(UUID_OWNER + uuid, filePath)
    return { uuid, isInherited: Boolean(owner) }
  }
  // The same one each time, until a save writes it into the file.
  const key = `${OWN_UUID}${uuid}:${filePath}`
  const own = ownerOf(key) || newUuid
  setOwner(key, own)
  setOwner(UUID_OWNER + own, filePath)
  return { uuid: own, isInherited: false }
}

/** After Save As, the open editor goes on with the new file. */
export function moveUuidTo(filePath: string, uuid: string): void {
  if (uuid) setOwner(UUID_OWNER + uuid, filePath)
}

function readKnownArchive(filePath: string): {
  current?: string
  folder?: string
  content?: string
} {
  try {
    return JSON.parse(localStorage.getItem(KEY + filePath) || '{}') || {}
  } catch {
    return {}
  }
}

/**
 * What a working folder holds, in short: the same value later means that nothing
 * was changed. The dates of a document change without any work on it.
 */
export async function contentOf(folder: string): Promise<string> {
  const { fsPromises, path } = nodeApi
  const parts: string[] = []
  const walk = async (from: string, name: string): Promise<void> => {
    for (const entry of await fsPromises.readdir(from, { withFileTypes: true })) {
      const part = `${name}${entry.name}`
      if (entry.name.startsWith('.') || part === 'index.info.json') continue
      const full = path.join(from, entry.name)
      const isFolder =
        typeof entry.isDirectory === 'function' ? entry.isDirectory() : entry.isFolder
      if (isFolder) await walk(full, `${part}/`)
      else if (/\.(html|json|css|md|txt)$/i.test(part)) {
        parts.push(`${part}:${hashText(await fsPromises.readFile(full, 'utf-8'))}`)
      } else parts.push(`${part}:${(await fsPromises.stat(full)).size}`)
    }
  }
  try {
    await walk(folder, '')
    return hashText(parts.sort().join('\n'))
  } catch {
    return ''
  }
}

/** `folder` is the working copy the file was unpacked into, or packed from. */
export async function rememberArchive(
  filePath: string,
  folder: string,
  content?: string
): Promise<void> {
  claimFolder(filePath, folder)
  const [current, held] = await Promise.all([signature(filePath), content ?? contentOf(folder)])
  if (!current) return
  try {
    localStorage.setItem(KEY + filePath, JSON.stringify({ current, folder, content: held }))
  } catch {
    // Storage full or unavailable: the next opening behaves as a first one.
  }
}

/** 'same' also means that `folder` is the working copy that goes with the file. */
export async function compareArchive(
  filePath: string,
  folder: string
): Promise<'same' | 'changed' | 'unknown'> {
  const known = readKnownArchive(filePath)
  const current = await signature(filePath)
  if (!known.current || !current) return 'unknown'
  if (known.current !== current) return 'changed'
  const isOwn = known.folder === folder && ownerOf(folderKey(folder)) === filePath
  return isOwn ? 'same' : 'unknown'
}

/** Whether the working copy has changes that were not saved to `filePath`. */
export async function hasChangesNotInFile(filePath: string): Promise<boolean> {
  const { current, folder, content } = readKnownArchive(filePath)
  if (!folder || !content || ownerOf(folderKey(folder)) !== filePath) return false
  const inFile = await signature(filePath)
  // The file was deleted: only the working copy is left.
  if (!inFile) return isGone(filePath)
  if (inFile !== current) return false
  const now = await contentOf(folder)
  return !!now && now !== content
}

const TEXT_KEY = 'ddoc.text:'
type KnownText = { hash?: string; live?: boolean }
const replacedByFile = new Set<string>()

function readKnownText(filePath: string): KnownText {
  try {
    return JSON.parse(localStorage.getItem(TEXT_KEY + filePath) || '{}') || {}
  } catch {
    return {}
  }
}

function writeKnownText(filePath: string, change: KnownText): void {
  try {
    const next = { ...readKnownText(filePath), ...change }
    localStorage.setItem(TEXT_KEY + filePath, JSON.stringify(next))
  } catch {
    // Storage full or unavailable: the next opening behaves as a first one.
  }
}

/** cyrb53: tells two texts apart, protects nothing. */
function hashText(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return `${text.length}:${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`
}

/**
 * On the web a document is a folder on the drive, so there is no archive to
 * compare: the text this browser last read or wrote is remembered instead.
 */
export function rememberFileText(filePath: string, text: string): void {
  writeKnownText(filePath, { hash: hashText(text) })
}

/** Whether someone else wrote the file since this browser last read or wrote it. */
export function isFileTextChanged(filePath: string, text: string): boolean {
  const { hash } = readKnownText(filePath)
  return Boolean(hash) && hash !== hashText(text)
}

/**
 * Once a document was in a live session, the session brings the changes of the
 * others. Writing the file's text into the local copy would then add it a
 * second time when both are merged.
 */
export function rememberLiveSession(filePath: string): void {
  writeKnownText(filePath, { live: true })
}

export function hadLiveSession(filePath: string): boolean {
  return Boolean(readKnownText(filePath).live)
}

/**
 * The web keeps what it read from the drive for the whole session. Asks again
 * for this file, and drops what was kept when it changed.
 */
export async function refreshIfFileChanged(filePath: string): Promise<void> {
  const { readFile, readFileUncached } = nodeApi.fsPromises as typeof nodeApi.fsPromises & {
    readFileUncached?: (filePath: string, encoding?: string) => Promise<string>
  }
  if (typeof readFileUncached !== 'function') return
  try {
    const now = await readFileUncached(filePath, 'utf-8')
    if (now !== (await readFile(filePath, 'utf-8'))) {
      window.dispatchEvent(new Event('dynadoc-fs-mutated'))
    }
  } catch {
    // The read that follows reports it.
  }
}

/** The next opening of this file shows its text, whatever the local copy says. */
export function replaceTextFromFile(filePath: string): void {
  replacedByFile.add(filePath)
}

export const isTextFromFile = (filePath: string): boolean => replacedByFile.has(filePath)

export function takeReplaceTextFromFile(filePath: string): boolean {
  return replacedByFile.delete(filePath)
}

/** Drops the texts kept for a document, so that they are read from its files. */
export async function forgetLocalText(
  documentUuid: string,
  documentPath = '',
  exceptRoom = ''
): Promise<void> {
  if (typeof indexedDB === 'undefined' || !indexedDB.databases) return
  const databases = await indexedDB.databases()
  // Rooms are named "<uuid>:<hash of the file>", with the uuid of the document,
  // or the one in its path when there is one (buildCollabDocId).
  const uuids = [documentUuid, documentPath.match(UUID_PATTERN)?.[0]].filter(Boolean)
  const names = databases
    .map((db) => db.name)
    .filter((name) => name !== exceptRoom && uuids.some((uuid) => name?.startsWith(`${uuid}:`)))
  await Promise.all(
    names.map(
      (name) =>
        new Promise<void>((resolve) => {
          // A tab being closed may still hold the database for a moment: the
          // deletion then waits for it, and this waits a bounded time.
          const timer = setTimeout(resolve, DELETE_TIMEOUT_MS)
          const request = indexedDB.deleteDatabase(name)
          request.onsuccess = request.onerror = () => {
            clearTimeout(timer)
            resolve()
          }
        })
    )
  )
}
