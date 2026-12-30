import fsp from 'fs/promises'
import path from 'path'
import { promisify } from 'util'
import { pipeline } from 'stream'
import Utils from './Utils'

/**
 * Keeps edits found in a document's cache folder when that folder is about to
 * be replaced by the saved document: after a crash, or a close without saving.
 *
 * They are packed next to the automatic versions of the same document, so they
 * show up under File > Restore Previous Version. The layout is the one
 * savePipeline.service.ts reads: <cache>/snapshots/<uuid>/index.json.
 */

const MARKER = /^\.([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

type VersionEntry = { path: string; createdAt: string; complete?: boolean }

async function documentUuid(folder: string): Promise<string> {
  try {
    const info = JSON.parse(await fsp.readFile(path.join(folder, 'index.info.json'), 'utf-8'))
    if (UUID.test(String(info?.uuid))) return String(info.uuid)
  } catch {
    // fall through to the marker file
  }
  for (const name of await fsp.readdir(folder)) {
    const match = MARKER.exec(name)
    if (match) return match[1]
  }
  return 'unknown'
}

async function newestChange(folder: string): Promise<number> {
  let newest = 0
  for (const item of await fsp.readdir(folder, { withFileTypes: true })) {
    const full = path.join(folder, item.name)
    if (item.isDirectory()) newest = Math.max(newest, await newestChange(full))
    else if (item.isFile()) newest = Math.max(newest, (await fsp.stat(full)).mtimeMs)
  }
  return newest
}

export async function backupUnsavedCache(folder: string, cacheRoot: string): Promise<void> {
  const versionsDir = path.join(cacheRoot, 'snapshots', await documentUuid(folder))
  const indexPath = path.join(versionsDir, 'index.json')
  let entries: VersionEntry[] = []
  try {
    const parsed = JSON.parse(await fsp.readFile(indexPath, 'utf-8'))
    if (Array.isArray(parsed)) entries = parsed
  } catch {
    // no versions yet
  }

  // An automatic version taken after the last edit already holds all of it.
  const latest = entries.find((entry) => entry?.complete)
  if (latest && Date.parse(latest.createdAt) >= (await newestChange(folder))) return

  const createdAt = new Date().toISOString()
  // Cut: with the date, a long name would be longer than a disk accepts.
  const name = [...path.basename(folder)].slice(0, 50).join('')
  const fileName = `${name}-${createdAt.replace(/[:.]/g, '-')}.xddoc`
  const target = path.join(versionsDir, fileName)
  await fsp.mkdir(versionsDir, { recursive: true })
  await Utils.ddocify(promisify(pipeline), folder, target)
  entries.unshift({ path: target, createdAt, complete: true })
  await fsp.writeFile(indexPath, JSON.stringify(entries, null, 2), 'utf-8')
}
