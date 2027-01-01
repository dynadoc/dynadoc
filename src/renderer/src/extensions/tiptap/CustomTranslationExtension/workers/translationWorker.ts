/** What the translation views use of a worker. */
export type TranslationWorker = { port: MessagePort }

let worker: Worker | null = null

/**
 * Connects to the worker that keeps the views of a translation in step.
 *
 * It is shared by the windows of the app where the browser can share one. Chrome
 * for Android has no SharedWorker: there, the views of the page share a plain one.
 */
export function connectTranslationWorker(): TranslationWorker {
  if (typeof SharedWorker !== 'undefined') {
    return new SharedWorker(new URL('./translation-worker.ts', import.meta.url), {
      type: 'module'
    })
  }
  worker ??= new Worker(new URL('./translation-worker.ts', import.meta.url), { type: 'module' })
  const { port1, port2 } = new MessageChannel()
  worker.postMessage(null, [port2])
  return { port: port1 }
}
