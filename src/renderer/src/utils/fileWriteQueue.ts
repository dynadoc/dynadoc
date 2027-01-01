/**
 * One write at a time per file, in the order they were asked for.
 *
 * Two writes of the same file under way together can land in either order, or
 * mix: a new slide was emptied that way by the placeholder written just before
 * it. Many callers do not wait for their write, so the order is kept here.
 *
 * Every write replaces the whole file, so among the writes that wait, only the
 * last one runs. Writes of different files do not wait for each other.
 */
type Write = () => Promise<void>

type WaitingWrite = {
  write: Write
  done: Promise<void>
  resolve: () => void
  reject: (error: unknown) => void
}

type FileQueue = { waiting: WaitingWrite | null }

const queues = new Map<string, FileQueue>()

/** The same file written as `C:\a\b`, `C:/a/b` or `file:///a/b` has one queue. */
const queueKey = (filePath: string): string =>
  filePath.replace(/^file:\/\//i, '').replace(/\\/g, '/')

/** Resolves once the file holds this content, or a later one. */
export function queueFileWrite(filePath: string, write: Write): Promise<void> {
  const key = queueKey(filePath)
  const queue = queues.get(key)
  if (!queue) {
    const started: FileQueue = { waiting: null }
    queues.set(key, started)
    return run(key, started, write)
  }
  if (queue.waiting) {
    queue.waiting.write = write
    return queue.waiting.done
  }
  let resolve!: () => void
  let reject!: (error: unknown) => void
  const done = new Promise<void>((onDone, onError) => {
    resolve = onDone
    reject = onError
  })
  queue.waiting = { write, done, resolve, reject }
  return done
}

async function run(key: string, queue: FileQueue, write: Write): Promise<void> {
  try {
    await write()
  } finally {
    const next = queue.waiting
    queue.waiting = null
    // A write that failed does not stop the next one.
    if (next) run(key, queue, next.write).then(next.resolve, next.reject)
    else queues.delete(key)
  }
}
