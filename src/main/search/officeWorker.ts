/**
 * Runs Office text extraction in a worker thread, so a large spreadsheet
 * never blocks the Electron main process (and with it every window).
 *
 * One worker per extractor, started on first use, requests answered in order.
 * The main process keeps one extractor per window, so a search in one window
 * never cancels another's. `cancel()` ends the work in flight: the worker is
 * terminated, pending requests resolve as cancelled, and the next request
 * starts a fresh worker.
 *
 * If the worker cannot run (its file is missing from the build, it fails to
 * load), extraction falls back to the main process, yielding between
 * packages, for the request in flight and every later one. A worker that
 * cannot load reports it asynchronously, with an `error` before any message,
 * so that is what marks it unusable.
 */

import { Worker } from 'worker_threads'
import { extractInProcess, type OfficeExtractor } from './officeCache'
import type { OfficeExtraction, OfficeKind } from './officeText'

export type OfficeWorkerRequest = { id: number; kind: OfficeKind; bytes: Uint8Array }
export type OfficeWorkerResponse = { id: number; extraction: OfficeExtraction }

export const CANCELLED: OfficeExtraction = {
  ok: false,
  reason: 'search cancelled',
  transient: true
}

type Pending = {
  resolve: (extraction: OfficeExtraction) => void
  /** The caller's bytes (the worker got a transferred copy), to retry in process. */
  bytes: Uint8Array
  kind: OfficeKind
}

export function createOfficeWorkerExtractor(workerPath: string): {
  extract: OfficeExtractor
  cancel: () => void
  dispose: () => void
} {
  let worker: Worker | null = null
  let broken = false
  let answered = false
  let nextId = 1
  const pending = new Map<number, Pending>()

  const settleAll = (extraction: OfficeExtraction): void => {
    for (const request of pending.values()) request.resolve(extraction)
    pending.clear()
  }

  /** The worker never answered: extract the waiting requests in process from now on. */
  const fallBack = (): void => {
    broken = true
    const waiting = [...pending.values()]
    pending.clear()
    for (const request of waiting) {
      void extractInProcess(request.bytes, request.kind).then(request.resolve)
    }
  }

  const start = (): Worker | null => {
    if (worker) return worker
    if (broken) return null
    let created: Worker
    try {
      created = new Worker(workerPath)
    } catch (err) {
      console.warn('[search] office worker unavailable, extracting in process:', err)
      broken = true
      return null
    }
    created.on('message', (message: OfficeWorkerResponse) => {
      answered = true
      const request = pending.get(message.id)
      if (!request) return
      pending.delete(message.id)
      if (pending.size === 0) created.unref()
      request.resolve(message.extraction)
    })
    created.on('error', (err) => {
      if (worker === created) worker = null
      if (!answered) {
        console.warn('[search] office worker could not run, extracting in process:', err)
        fallBack()
        return
      }
      console.warn('[search] office worker failed:', err)
      settleAll({ ok: false, reason: 'extraction failed', transient: true })
    })
    created.on('exit', () => {
      if (worker === created) worker = null
    })
    // An idle worker must not keep the process alive; a busy one must.
    created.unref()
    worker = created
    return created
  }

  const extract: OfficeExtractor = (bytes, kind) => {
    const target = start()
    if (!target) return extractInProcess(bytes, kind)
    const id = nextId++
    // A Buffer from fs can share its memory with other buffers: copy, then
    // hand the copy over without a second copy.
    const copy = new Uint8Array(bytes)
    return new Promise((resolve) => {
      pending.set(id, { resolve, bytes, kind })
      target.ref()
      target.postMessage({ id, kind, bytes: copy } satisfies OfficeWorkerRequest, [copy.buffer])
    })
  }

  const cancel = (): void => {
    if (!worker || pending.size === 0) return
    const stopping = worker
    worker = null
    settleAll(CANCELLED)
    void stopping.terminate()
  }

  const dispose = (): void => {
    settleAll(CANCELLED)
    if (worker) void worker.terminate()
    worker = null
  }

  return { extract, cancel, dispose }
}
