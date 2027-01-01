/**
 * The files of a document are uploaded again after a save, one after the other.
 * A file that is renamed or deleted meanwhile must not be: it would come back
 * under the name it had.
 */
type Sync = { gone: string[]; step: Promise<unknown> }

const syncs = new Set<Sync>()
const bare = (path: string): string => path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')

/** Runs `upload` for each file that is still where it was. */
export async function forEachFile(
  paths: string[],
  upload: (path: string) => Promise<unknown>
): Promise<void> {
  const sync: Sync = { gone: [], step: Promise.resolve() }
  syncs.add(sync)
  try {
    for (const path of paths) {
      const file = bare(path)
      if (sync.gone.some((gone) => file === gone || file.startsWith(`${gone}/`))) continue
      sync.step = upload(path)
      await sync.step
    }
  } finally {
    syncs.delete(sync)
  }
}

/** Before a file or a folder leaves its place: waits for the upload that is going on. */
export async function leavePlace(path: string): Promise<void> {
  for (const sync of syncs) sync.gone.push(bare(path))
  await Promise.allSettled([...syncs].map((sync) => sync.step))
}
