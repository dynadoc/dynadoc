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

/** `folder` is the working copy the file was unpacked into, or packed from. */
export async function rememberArchive(filePath: string, folder: string): Promise<void> {
  const current = await signature(filePath)
  if (!current) return
  try {
    localStorage.setItem(KEY + filePath, JSON.stringify({ current, folder }))
  } catch {
    // Storage full or unavailable: the next opening behaves as a first one.
  }
}

/** 'same' also means that `folder` is the working copy that goes with the file. */
export async function compareArchive(
  filePath: string,
  folder: string
): Promise<'same' | 'changed' | 'unknown'> {
  let known: { current?: string; folder?: string } = {}
  try {
    known = JSON.parse(localStorage.getItem(KEY + filePath) || '{}') || {}
  } catch {
    // unknown
  }
  const current = await signature(filePath)
  if (!known.current || !current) return 'unknown'
  if (known.current !== current) return 'changed'
  return known.folder === folder ? 'same' : 'unknown'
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
