/**
 * The private folder where Dynadoc keeps the working copy of each document,
 * `<root>/<id of the document>/<name>/`. See docs/FILE_FORMAT.md, "The working
 * folder".
 */
import fsp from 'fs/promises'
import { randomBytes } from 'crypto'
import path from 'path'
import { isDeepStrictEqual } from 'util'
import { STATE_FOLDER } from '../documentFormat/format'
import { openDocument } from '../documentFormat/read'
import { readState, stampOf } from '../documentFormat/state'
import { unpackDocument } from '../documentFormat/unpack'
import { DOCUMENT_UNPACK_LIMITS } from './Utils'

/** Files being written. Inside the root, so that a rename stays on one disk. */
const WRITING_FOLDER = '.writing'
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export const isDocumentId = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value)

const DAY_MS = 24 * 60 * 60 * 1000
/** A copy of a saved document is remade when it is opened: it can go after this. */
const UNUSED_AFTER_MS = 30 * DAY_MS
/** Copies compared with their file each time: the others wait for the next start. */
const COMPARED_AT_ONCE = 10
/** Nothing that is being written takes this long. */
const LEFTOVER_AFTER_MS = DAY_MS
/** Another program (a virus scanner, a backup) can hold a file for a moment. */
const BUSY = new Set(['EPERM', 'EACCES', 'EBUSY'])
const BUSY_WAITS_MS = [20, 80, 250]

/** Only the user of this computer can read it. */
export async function ensurePrivateFolder(folder: string): Promise<void> {
  await fsp.mkdir(folder, { recursive: true, mode: 0o700 })
  if (process.platform === 'win32') return
  await fsp.chmod(folder, 0o700).catch((error) => {
    console.warn('The rights of a private folder could not be set', error)
  })
}

async function renameOver(from: string, to: string): Promise<void> {
  for (const wait of BUSY_WAITS_MS) {
    try {
      return await fsp.rename(from, to)
    } catch (error) {
      if (!BUSY.has((error as NodeJS.ErrnoException).code ?? '')) throw error
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }
  return fsp.rename(from, to)
}

/**
 * Writes a file of the working storage in one step: after a crash or on a full
 * disk it holds the previous content or the new one, never a part of it.
 */
export async function writeWorkingFile(
  root: string,
  target: string,
  data: string | Uint8Array,
  encoding?: BufferEncoding
): Promise<void> {
  // As a plain write does: a missing folder is an error of the caller.
  await fsp.access(path.dirname(target))
  const folder = path.join(root, WRITING_FOLDER)
  const partial = path.join(folder, `${process.pid}-${randomBytes(8).toString('hex')}`)
  await fsp.mkdir(folder, { recursive: true, mode: 0o700 })
  try {
    const file = await fsp.open(partial, 'wx')
    try {
      await file.writeFile(data, encoding)
      // Without this, a power cut can leave the new name on an empty file.
      await file.sync()
    } finally {
      await file.close()
    }
    await renameOver(partial, target)
  } catch (error) {
    await fsp.rm(partial, { force: true }).catch(() => {})
    if (!BUSY.has((error as NodeJS.ErrnoException).code ?? '')) throw error
    // Something keeps the file open and it cannot be replaced: write into it.
    await fsp.writeFile(target, data, encoding)
  }
}

/** Size of each file of a copy, but not of what the application keeps for itself. */
async function listFiles(folder: string, below = ''): Promise<Map<string, number>> {
  const files = new Map<string, number>()
  for (const item of await fsp.readdir(path.join(folder, below), { withFileTypes: true })) {
    const relative = below ? `${below}/${item.name}` : item.name
    if (!below && (item.name === STATE_FOLDER || isDocumentId(item.name.slice(1)))) continue
    if (item.isDirectory()) {
      for (const [name, size] of await listFiles(folder, relative)) files.set(name, size)
    } else {
      files.set(relative, (await fsp.stat(path.join(folder, relative))).size)
    }
  }
  return files
}

const isInfo = (name: string): boolean => name.endsWith('.info.json')
/** The information about a document without its dates and what is empty. */
function readInfo(data: Buffer): unknown {
  const isLeftOut = ([key, value]: [string, unknown]): boolean =>
    value === null || key === 'createdAt' || key === 'updatedAt'
  const info: Record<string, unknown> = JSON.parse(data.toString('utf-8'))
  return Object.fromEntries(Object.entries(info).filter((entry) => !isLeftOut(entry)))
}

async function isSameContent(one: string, other: string): Promise<boolean> {
  const [files, others] = [await listFiles(one), await listFiles(other)]
  if (files.size !== others.size) return false
  for (const [name, size] of files) {
    if (isInfo(name) ? !others.has(name) : others.get(name) !== size) return false
  }
  for (const name of files.keys()) {
    const [mine, its] = [
      await fsp.readFile(path.join(one, name)),
      await fsp.readFile(path.join(other, name))
    ]
    if (mine.equals(its)) continue
    if (!isInfo(name) || !isDeepStrictEqual(readInfo(mine), readInfo(its))) return false
  }
  return true
}

const localState = (folder: string): string => path.join(folder, STATE_FOLDER, 'local.json')

async function isUnusedSince(folder: string, before: number): Promise<boolean> {
  if ((await fsp.stat(localState(folder))).mtimeMs > before) return false
  for (const name of (await listFiles(folder)).keys()) {
    if ((await fsp.stat(path.join(folder, name))).mtimeMs > before) return false
  }
  return true
}

/**
 * Whether the saved file has everything this copy has: it is unpacked once more
 * and compared. Any doubt means no, for a copy that is kept costs some space and
 * one that is removed can cost a text.
 */
async function isSameAsItsFile(root: string, folder: string): Promise<boolean> {
  const state = await readState(folder)
  if (!state?.archive || !state.archiveStamp) return false
  if ((await stampOf(state.archive)) !== state.archiveStamp) return false
  const again = path.join(root, WRITING_FOLDER, `${process.pid}-${randomBytes(8).toString('hex')}`)
  try {
    const document = await openDocument(state.archive)
    try {
      await unpackDocument(document, again, folder, DOCUMENT_UNPACK_LIMITS)
    } finally {
      await document.zip.close()
    }
    return await isSameContent(folder, again)
  } catch {
    // An imported Word file, a sealed one, a damaged one.
    return false
  } finally {
    await fsp.rm(again, { recursive: true, force: true })
  }
}

const isLeftover = (name: string): boolean =>
  /\.unpack$|\.partial$|_temp_pack(\.[xs]ddoc)?(\.lock)?$|\.tmp-\d+$/.test(name)

async function removeOlder(folder: string, before: number, all: boolean): Promise<void> {
  for (const item of await fsp.readdir(folder).catch(() => [] as string[])) {
    if (!all && !isLeftover(item)) continue
    const full = path.join(folder, item)
    if ((await fsp.stat(full)).mtimeMs < before)
      await fsp.rm(full, { recursive: true, force: true })
  }
}

/**
 * Frees what nobody needs any more: pieces of writes that were interrupted, and
 * copies of saved documents not opened for a month. A document that was never
 * saved, or has changes its file does not have, is always kept.
 */
export async function cleanWorkingStorage(
  root: string,
  inUse: (folder: string) => boolean = () => false,
  now = Date.now()
): Promise<string[]> {
  const removed: string[] = []
  let compared = 0
  await removeOlder(path.join(root, WRITING_FOLDER), now - LEFTOVER_AFTER_MS, true)
  await removeOlder(root, now - LEFTOVER_AFTER_MS, false)
  for (const id of await fsp.readdir(root).catch(() => [] as string[])) {
    if (!isDocumentId(id)) continue
    const parent = path.join(root, id)
    try {
      await removeOlder(parent, now - LEFTOVER_AFTER_MS, false)
      for (const item of await fsp.readdir(parent, { withFileTypes: true })) {
        const folder = path.join(parent, item.name)
        if (!item.isDirectory() || inUse(folder)) continue
        if (compared >= COMPARED_AT_ONCE) continue
        if (!(await isUnusedSince(folder, now - UNUSED_AFTER_MS))) continue
        compared += 1
        if (!(await isSameAsItsFile(root, folder))) {
          // Not compared again before another month.
          await fsp.utimes(localState(folder), new Date(now), new Date(now))
          continue
        }
        await fsp.rm(folder, { recursive: true, force: true })
        removed.push(folder)
      }
      // Only succeeds when nothing is left in it.
      if ((await fsp.stat(parent)).mtimeMs < now - LEFTOVER_AFTER_MS) await fsp.rmdir(parent)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? ''
      if (code !== 'ENOTEMPTY' && code !== 'ENOENT') {
        console.warn('A working copy could not be checked', error)
      }
    }
  }
  return removed
}
