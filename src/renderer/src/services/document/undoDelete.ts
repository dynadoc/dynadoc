import toast from 'svelte-hot-french-toast'
import UndoToast from '../../components/common/toast/UndoToast.svelte'
import { nodeApi } from '../../utils/shims/node'
import { replaceTextFromFile } from '../../utils/localTextState'
import Utils from '../../utils/Utils'

/** What is kept in memory to give back; above this, the user is asked first. */
const MAX_BYTES = 30 * 1024 * 1024
const UNDO_MS = 8000

export type KeptFiles = { restore: () => Promise<void> }

/**
 * The editor keeps the text of each path. What is now at this one is another
 * file: the page that had the name before must not come back in it.
 */
export async function readFromFiles(item: {
  path: string
  isFolder: boolean
  /** Where it is about to go. */
  to?: string
}): Promise<void> {
  const { path, isFolder, to = path } = item
  if (!isFolder) return replaceTextFromFile(to)
  const { join } = nodeApi.path
  for (const name of await nodeApi.fsPromises.readdir(path)) {
    const stat = await nodeApi.fsPromises.stat(join(path, name))
    await readFromFiles({
      path: join(path, name),
      isFolder: stat.isDirectory(),
      to: join(to, name)
    })
  }
}

/** Reads files and folders before they are deleted; null when they are too big to keep. */
export async function keepForUndo(paths: string[]): Promise<KeptFiles | null> {
  // What was typed a moment ago is not in the files yet.
  await Utils.flushPendingWrites().catch(() => undefined)
  const files = new Map<string, Uint8Array>()
  const folders: string[] = []
  let bytes = 0

  const keep = async (path: string): Promise<boolean> => {
    const stat = await nodeApi.fsPromises.stat(path)
    if (stat.isDirectory()) {
      folders.push(path)
      for (const name of await nodeApi.fsPromises.readdir(path)) {
        if (!(await keep(nodeApi.path.join(path, name)))) return false
      }
      return true
    }
    bytes += stat.size || 0
    if (bytes > MAX_BYTES) return false
    files.set(path, await nodeApi.fsPromises.readFile(path))
    return true
  }

  try {
    for (const path of paths) if (!(await keep(path))) return null
  } catch {
    return null
  }
  return {
    restore: async () => {
      for (const folder of folders) await nodeApi.fsPromises.mkdir(folder, { recursive: true })
      for (const [path, content] of files) {
        await nodeApi.fsPromises.writeFile(path, content)
        replaceTextFromFile(path)
      }
    }
  }
}

export function offerUndo(message: string, undo: () => Promise<void>): void {
  toast(UndoToast, { duration: UNDO_MS, props: { message, undo } })
}
