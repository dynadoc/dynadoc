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

/** Drops the texts kept for a document, so that they are read from its files. */
export async function forgetLocalText(documentUuid: string): Promise<void> {
  if (!documentUuid || typeof indexedDB === 'undefined' || !indexedDB.databases) return
  const databases = await indexedDB.databases()
  // Rooms are named "<document uuid>:<hash of the file>" (buildCollabDocId).
  const names = databases.map((db) => db.name).filter((n) => n?.startsWith(`${documentUuid}:`))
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
