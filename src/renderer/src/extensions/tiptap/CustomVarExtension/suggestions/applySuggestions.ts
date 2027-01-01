/**
 * Replaces the accepted values with chips, in the editor of each document.
 *
 * The files are never rewritten on disk: an open document lives in its editor
 * and its collaborative state, which would write the old text back.
 */
import type { Editor } from '@tiptap/core'
import { DocumentModel, type DocumentEditorModel } from '../../../../models/Document'
import { _$_documentEditorsList, _$_wysiwygEditorsList } from '../../../../stores/editor.store'
import EditorCommonUtils from '../../../../utils/common.utils'
import { resolveEditorIdentity } from '../../../../utils/editorIdentity'
import Utils from '../../../../utils/Utils'
import {
  areVariablesReady,
  getVariable,
  getVariableId,
  loadAndDefineVariables,
  setVariable,
  VariableManipulatorUtils,
  type VariableValue
} from '../stores/variableManipulator'
import { pathKey } from './readFolder'
import { findReplaceable, replaceWithChips } from './replaceWithChips'

/** The two scopes of the variable menu: "This document" and "All my files". */
export type SuggestionScope = 'package' | 'desktop'

export type AcceptedSuggestion = {
  text: string
  name: string
  scope: SuggestionScope
  /** The documents it was found in. */
  paths: string[]
}

export type DocumentOutcome = {
  path: string
  replaced: number
  skipped: number
  /** Why nothing was replaced in the document. */
  problem?: 'unavailable' | 'read-only' | 'suggesting'
}

const READY_TIMEOUT = 20_000
const SETTLE_TIME = 1500
const POLL = 80

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

type OpenedDocument = { documentEditor: DocumentEditorModel; editor: Editor }

/** Opens the document in a tab and waits for its text and its variables. */
async function openDocument(path: string, texts: string[]): Promise<OpenedDocument | null> {
  await EditorCommonUtils.addNewDocumentEditor(path, null)
  const documentEditor = _$_documentEditorsList.getActiveSync()
  const document = documentEditor?.document
  const opened = [document?.path, document?.getMainFilePath?.()]
  if (!documentEditor || !opened.some((other) => other && pathKey(other) === pathKey(path))) {
    return null
  }

  const deadline = Date.now() + READY_TIMEOUT
  let readySince = 0
  while (Date.now() < deadline) {
    const editor = _$_wysiwygEditorsList.getItem(resolveEditorIdentity(documentEditor))
    if (editor && !editor.isDestroyed && editor.view.dom.isConnected) {
      if (!areVariablesReady(documentEditor)) await loadAndDefineVariables(documentEditor)
      if (areVariablesReady(documentEditor)) {
        readySince ||= Date.now()
        // The text can come after the editor; it can also have changed since.
        const hasText = texts.some((text) => findReplaceable(editor.state.doc, text).matches.length)
        if (hasText || Date.now() - readySince > SETTLE_TIME) return { documentEditor, editor }
      }
    }
    await wait(POLL)
  }
  return null
}

/** Whether `name` shows `text` in the document, once created if it has to be. */
function ensureVariable(
  { name, text, scope }: AcceptedSuggestion,
  documentEditor: DocumentEditorModel
): boolean {
  if (!getVariableId(name, documentEditor)) {
    const value: Partial<VariableValue> = {
      type: VariableManipulatorUtils.VAR_TYPE.text,
      value: text,
      visibility: scope,
      source: 'user'
    }
    setVariable(name, value as VariableValue, documentEditor)
  }
  const variable = getVariable(name, documentEditor, false) as VariableValue | undefined
  return variable?.value === text
}

async function applyToDocument(
  path: string,
  suggestions: AcceptedSuggestion[]
): Promise<DocumentOutcome> {
  const nothing = { path, replaced: 0, skipped: 0 }
  const opened = await openDocument(
    path,
    suggestions.map(({ text }) => text)
  )
  if (!opened) return { ...nothing, problem: 'unavailable' }
  const { documentEditor, editor } = opened
  const isReadOnly = documentEditor.document?.openMode === DocumentModel.OpenMode.READ
  if (!editor.isEditable || isReadOnly) return { ...nothing, problem: 'read-only' }
  // Chips would change the document behind the review.
  const review = (editor.storage as { review?: { enabled?: boolean } }).review
  if (review?.enabled) return { ...nothing, problem: 'suggesting' }

  const outcome: DocumentOutcome = { ...nothing }
  const usable = suggestions.filter((suggestion) => {
    const { matches, skipped } = findReplaceable(editor.state.doc, suggestion.text)
    if (matches.length && ensureVariable(suggestion, documentEditor)) return true
    outcome.skipped += matches.length + skipped
    return false
  })
  if (!usable.length) return outcome

  const { tr } = editor.state
  for (const { replaced, skipped } of replaceWithChips(tr, usable)) {
    outcome.replaced += replaced
    outcome.skipped += skipped
  }
  editor.view.dispatch(tr)
  // Its tab may be put to sleep by the next documents: save it now.
  await Utils.flushPendingWrites()
  return outcome
}

type ApplyOptions = {
  signal: AbortSignal
  onProgress: (done: number, total: number) => void
}

/** One document after the other; an abort stops before the next one. */
export async function applySuggestions(
  suggestions: AcceptedSuggestion[],
  { signal, onProgress }: ApplyOptions
): Promise<DocumentOutcome[]> {
  const previous = _$_documentEditorsList.getActiveSync()
  const paths = [...new Set(suggestions.flatMap((suggestion) => suggestion.paths))]
  const outcomes: DocumentOutcome[] = []
  for (const path of paths) {
    if (signal.aborted) break
    onProgress(outcomes.length, paths.length)
    const inDocument = suggestions.filter((suggestion) => suggestion.paths.includes(path))
    try {
      outcomes.push(await applyToDocument(path, inDocument))
    } catch (error) {
      console.error('[variable suggestions] document not changed', path, error)
      outcomes.push({ path, replaced: 0, skipped: 0, problem: 'unavailable' })
    }
  }
  if (previous) _$_documentEditorsList.setActive(resolveEditorIdentity(previous))
  return outcomes
}

/** Opens the document on one occurrence of `text`, counted from 0. */
export async function showOccurrence(path: string, text: string, index: number): Promise<boolean> {
  const opened = await openDocument(path, [text])
  if (!opened) return false
  const { matches } = findReplaceable(opened.editor.state.doc, text)
  const match = matches[index] ?? matches[0]
  if (!match) return false
  const { from, to } = match
  return opened.editor.chain().focus().setTextSelection({ from, to }).scrollIntoView().run()
}
