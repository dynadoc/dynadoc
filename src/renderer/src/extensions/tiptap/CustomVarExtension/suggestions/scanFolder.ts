import { get } from 'svelte/store'
import { _$_documentEditorsList } from '../../../../stores/editor.store'
import Utils from '../../../../utils/Utils'
import { loadGlobalVariables } from '../stores/globalVariables'
import { variableNameKey, type VariableCandidate } from './findCandidates'
import { pathKey, readFolder, readVariables, type FolderReadResult } from './readFolder'
import type { SuggestionsRequest } from './suggestions.worker'

export type ScanResult = FolderReadResult & {
  candidates: VariableCandidate[]
  /** The name of each document read, by its path. */
  documents: Map<string, string>
  /** Names a new variable cannot take, as `variableNameKey` writes them. */
  takenNames: Set<string>
}

type ScanOptions = {
  recursive: boolean
  signal: AbortSignal
  onProgress: (read: number, total: number) => void
}

/** Reads the folder and finds what repeats in it. Rejects once aborted. */
export async function scanFolder(folder: string, options: ScanOptions): Promise<ScanResult> {
  const { signal } = options
  const documents = new Map<string, string>()
  const takenNames = new Set<string>()
  const existingValues: string[] = []
  const addVariables = (names: string[], values: string[]): void => {
    names.forEach((name) => takenNames.add(variableNameKey(name)))
    existingValues.push(...values)
  }

  const worker = new Worker(new URL('./suggestions.worker.ts', import.meta.url), { type: 'module' })
  const send = (request: SuggestionsRequest): void => worker.postMessage(request)
  try {
    // What was typed a moment ago is searched too.
    await Utils.flushPendingWrites()
    const globals = readVariables(await loadGlobalVariables())
    addVariables(globals.names, globals.values)

    const openPacked = new Map<string, string>()
    for (const { document } of get(_$_documentEditorsList)) {
      if (document?.path && document.cachePath) {
        openPacked.set(pathKey(document.path), document.cachePath)
      }
    }
    const result = await readFolder(folder, {
      ...options,
      openPacked,
      onDocument: ({ path, name, html, variableNames, variableValues }) => {
        documents.set(path, name)
        addVariables(variableNames, variableValues)
        send({ type: 'document', id: path, html })
      }
    })
    const candidates = await new Promise<VariableCandidate[]>((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data)
      worker.onerror = (event) => reject(new Error(event.message || 'The search failed'))
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      signal.throwIfAborted()
      send({ type: 'find', existingValues })
    })
    return { ...result, candidates, documents, takenNames }
  } finally {
    worker.terminate()
  }
}
