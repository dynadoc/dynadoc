/** What the ribbon, the menus and the Review pane do with changes and comments. */
import { get } from 'svelte/store'
import { _ } from 'svelte-i18n'
import toast from 'svelte-hot-french-toast'
import type { Editor } from '@tiptap/core'
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { _$_documentEditorsList, _$_wysiwygEditorsList } from '../stores/editor.store'
import { _$_reviewTab } from '../stores/documentView.store'
import { openConfirmModal } from '../stores/confirmModal.store'
import { closeCoveredPopover, toggleCoveredPopover } from '../extensions/tiptap/coveredText/popover'
import {
  changeParts,
  REVIEW_DECISION,
  settle,
  type Change,
  type ChangePart
} from '../extensions/tiptap/CustomReviewExtension/changes'
import { changeAt, changesOf, isShown } from '../extensions/tiptap/CustomReviewExtension/reviewLook'
import CommentPopover from '../extensions/tiptap/CustomWordCommentExtension/components/CommentPopover.svelte'
import {
  commentAt,
  commentsOf,
  type CommentItem
} from '../extensions/tiptap/CustomWordCommentExtension/comments'
import { focusWordComment } from '../extensions/tiptap/CustomWordCommentExtension/stores/commentFocus.store'
import { openPane } from './view/documentView'

export type MarkupMode = 'all' | 'simple' | 'none' | 'original'

const t = (key: string, values?: Record<string, string | number>): string =>
  get(_)(key, values ? { values } : undefined)
const say = (key: string): void => void toast(t(key), { id: 'review', position: 'bottom-center' })

/** The text being reviewed: the document that is shown, in the language that is shown. */
export const reviewedEditor = (): Editor | null =>
  (_$_wysiwygEditorsList.getDisplayedEntry()?.editor as Editor) ?? null

function saveSettings(patch: Record<string, unknown>): void {
  const active = _$_documentEditorsList.getActiveSync()
  if (!active) return
  _$_documentEditorsList.updateDocumentConfig(active.id, (doc) => {
    doc.config.reviewSettings = { ...doc.config.reviewSettings, ...patch }
  })
}

const settings = (): Record<string, unknown> =>
  (_$_documentEditorsList.getActiveSync()?.document?.config?.reviewSettings ?? {}) as Record<
    string,
    unknown
  >

/* ---- Tracking and how it looks ---- */

export const isTracking = (): boolean => Boolean(reviewedEditor()?.storage.review?.enabled)

export function setTracking(isOn = !isTracking()): boolean {
  const editor = reviewedEditor()
  if (!editor) return false
  editor.commands.setReviewMode(isOn)
  saveSettings({ trackChangesEnabled: isOn })
  return true
}

export const markupMode = (): MarkupMode => (settings().markupMode as MarkupMode) || 'all'

/** The element that says how changes and comments are shown. */
const rootOf = (editor: Editor): HTMLElement | null =>
  editor.view.dom.closest<HTMLElement>('.editor-shell') ?? editor.view.dom.parentElement

export function setMarkup(mode: MarkupMode): boolean {
  const editor = reviewedEditor()
  const root = editor && rootOf(editor)
  if (!root) return false
  root.classList.remove(...['all', 'simple', 'none', 'original'].map((m) => `review-markup-${m}`))
  root.classList.add(`review-markup-${mode}`)
  saveSettings({ markupMode: mode })
  return true
}

export const areCommentsShown = (): boolean => settings().commentsVisible !== false

export function showComments(isShown = !areCommentsShown()): boolean {
  const editor = reviewedEditor()
  const root = editor && rootOf(editor)
  if (!root) return false
  root.classList.toggle('review-comments-hidden', !isShown)
  saveSettings({ commentsVisible: isShown })
  return true
}

export function hideResolved(isHidden: boolean): void {
  const editor = reviewedEditor()
  if (!editor) return
  editor.storage.review.hideResolvedComments = isHidden
  saveSettings({ hideResolvedComments: isHidden })
  editor.view.dispatch(editor.state.tr)
}

/* ---- Changes ---- */

/** The changes that the filter lets through. */
export const shownChanges = (editor: Editor | null = reviewedEditor()): Change[] =>
  editor
    ? changesOf(editor.state.doc).filter((one) => isShown(one, editor.storage.review?.filter ?? {}))
    : []

export const hasChanges = (): boolean => shownChanges().length > 0

const changeHere = (editor: Editor): Change | null =>
  changeAt(editor.state, editor.state.selection.from)

export const isOnChange = (): boolean => {
  const editor = reviewedEditor()
  return Boolean(editor && partsHere(editor).length)
}

/** What is selected, or the change at the cursor. */
function partsHere(editor: Editor): ChangePart[] {
  const { doc, selection } = editor.state
  const { from, to, empty } = selection
  if (empty) return changeHere(editor)?.parts ?? []
  const filter = editor.storage.review?.filter ?? {}
  return changeParts(doc, from, to).filter((part) => isShown(part, filter))
}

function decide(editor: Editor, parts: ChangePart[], isAccepted: boolean): boolean {
  if (!parts.length || !editor.isEditable) return false
  const tr = settle(editor.state.tr, parts, isAccepted)
  if (!tr.docChanged) return false
  editor.view.dispatch(
    // Undone by itself, not with what was done just before.
    closeHistory(tr)
      .setMeta(REVIEW_DECISION, isAccepted ? 'accept' : 'reject')
      // The table or the picture was deleted before, with its warning.
      .setMeta('bypassWarning', true)
  )
  return true
}

export function goToChange(change: Change): void {
  const editor = reviewedEditor()
  if (!editor) return
  const { doc, tr } = editor.state
  const [{ from, to, block }] = change.parts
  const node = doc.nodeAt(from)
  const last = change.parts[change.parts.length - 1]
  const selection =
    block && !node?.isTextblock && node && NodeSelection.isSelectable(node)
      ? NodeSelection.create(doc, from)
      : block && change.parts.length === 1
        ? Selection.near(doc.resolve(from + 1))
        : TextSelection.between(
            doc.resolve(from),
            doc.resolve(block ? last.to : Math.max(to, last.to))
          )
  editor.view.dispatch(tr.setSelection(selection).scrollIntoView())
  showInPage(editor, from)
}

/** The page scrolls in its own frame, which the editor does not always move. */
function showInPage(editor: Editor, pos: number): void {
  const at = editor.view.domAtPos(pos + 1 > editor.state.doc.content.size ? pos : pos + 1).node
  const element = at instanceof Element ? at : at.parentElement
  element?.scrollIntoView({ block: 'nearest' })
  editor.view.focus()
}

export function nextChange(step: 1 | -1 = 1): boolean {
  const editor = reviewedEditor()
  const changes = shownChanges(editor)
  if (!editor || !changes.length) {
    say('There are no tracked changes.')
    return false
  }
  const { from, to } = editor.state.selection
  const here = changeHere(editor)
  const others = changes.filter((change) => change !== here)
  const next =
    step > 0
      ? (others.find((change) => change.from >= to) ?? changes[0])
      : (others.filter((change) => change.from < from).pop() ?? changes[changes.length - 1])
  goToChange(next)
  return true
}

/** Settles what is selected or under the cursor. Without any, it goes to the next change. */
export function settleHere(isAccepted: boolean, isMoving = true): boolean {
  const editor = reviewedEditor()
  if (!editor) return false
  const parts = partsHere(editor)
  if (!parts.length) return nextChange()
  const isDone = decide(editor, parts, isAccepted)
  if (isDone && isMoving && shownChanges(editor).length) nextChange()
  return isDone
}

export function settleChange(id: string, isAccepted: boolean): boolean {
  const editor = reviewedEditor()
  if (!editor) return false
  const parts = changesOf(editor.state.doc)
    .filter((change) => change.id === id)
    .flatMap((change) => change.parts)
  return decide(editor, parts, isAccepted)
}

/** Settles every change that the filter shows. */
export function settleAll(isAccepted: boolean): boolean {
  const editor = reviewedEditor()
  if (!editor) return false
  const changes = shownChanges(editor)
  if (!changes.length) {
    say('There are no tracked changes.')
    return false
  }
  // In the order of the text, which settling needs.
  const ids = new Set(changes.map(({ id, kind }) => `${kind}:${id}`))
  const parts = changeParts(editor.state.doc).filter(({ id, kind }) => ids.has(`${kind}:${id}`))
  if (!decide(editor, parts, isAccepted)) return false
  toast.success(
    t(isAccepted ? '{count} changes accepted' : '{count} changes rejected', {
      count: changes.length
    }),
    { id: 'review', position: 'bottom-center' }
  )
  return true
}

/* ---- Comments ---- */

/** The selection, or the word at the cursor. */
function rangeToComment(editor: Editor): { from: number; to: number } | null {
  const { selection } = editor.state
  const { from, to, $from, empty } = selection
  if (!empty) return { from, to }
  if (!$from.parent.isTextblock) return null
  const text = $from.parent.textBetween(0, $from.parent.content.size, ' ', ' ')
  const before = text.slice(0, $from.parentOffset).match(/[\p{L}\p{N}_'’-]*$/u)?.[0].length ?? 0
  const after = text.slice($from.parentOffset).match(/^[\p{L}\p{N}_'’-]*/u)?.[0].length ?? 0
  return before + after ? { from: from - before, to: from + after } : null
}

/** Opens a small window next to the text to write a comment about it. */
export function startComment(): boolean {
  const editor = reviewedEditor()
  if (!editor?.isEditable) return false
  const range = rangeToComment(editor)
  if (!range) {
    say('Select the text to comment on.')
    return false
  }
  if (!areCommentsShown()) showComments(true)
  editor.commands.setCommentDraft(range)
  const findDraft = (): HTMLElement | null =>
    editor.isDestroyed ? null : editor.view.dom.querySelector<HTMLElement>('.comment-draft')
  const anchor = findDraft()
  if (!anchor) {
    editor.commands.setCommentDraft(null)
    say('Select the text to comment on.')
    return false
  }
  closeCoveredPopover()
  toggleCoveredPopover(CommentPopover, anchor, { editor }, findDraft)
  return true
}

const commentHere = (editor: Editor): CommentItem | null =>
  commentAt(editor.state.doc, editor.state.selection.from)

export const isOnComment = (): boolean => {
  const editor = reviewedEditor()
  return Boolean(editor && commentHere(editor))
}

export function goToComment({ id, from, to }: CommentItem): void {
  const editor = reviewedEditor()
  if (!editor) return
  const { doc, tr } = editor.state
  editor.view.dispatch(
    tr.setSelection(TextSelection.between(doc.resolve(from), doc.resolve(to))).scrollIntoView()
  )
  editor.commands.setActiveComment(id)
  showInPage(editor, from)
  focusWordComment(id, { scroll: false })
}

export function nextComment(step: 1 | -1 = 1): boolean {
  const editor = reviewedEditor()
  if (!editor) return false
  const isHidden = editor.storage.review?.hideResolvedComments
  const comments = commentsOf(editor.state.doc).filter(({ resolved }) => !(isHidden && resolved))
  if (!comments.length) {
    say('There are no comments.')
    return false
  }
  const { from } = editor.state.selection
  const next =
    step > 0
      ? (comments.find((one) => one.from > from) ?? comments[0])
      : (comments.filter((one) => one.from < from).pop() ?? comments[comments.length - 1])
  goToComment(next)
  return true
}

/** Opens the comment at the cursor where it can be answered. */
export function replyHere(): boolean {
  const editor = reviewedEditor()
  const comment = editor && commentHere(editor)
  if (!comment) {
    say('Put the cursor in a commented text.')
    return false
  }
  openReview('comments')
  focusWordComment(comment.id, { scroll: false, source: 'reply' })
  return true
}

/** A comment that was clicked in the text, when there is no margin to open it in. */
export function showInPane(editor: Editor): void {
  const shell = editor.view.dom.closest('.editor-shell')
  if (shell?.classList.contains('review-comments-hidden')) return
  const margin = shell?.querySelector<HTMLElement>('.comment-margin')
  if (!margin?.offsetParent) openReview('comments')
}

export function resolveHere(): boolean {
  const editor = reviewedEditor()
  const comment = editor && commentHere(editor)
  return Boolean(comment && editor.commands.resolveWordComment(comment.id, !comment.resolved))
}

export function deleteComments(which: 'here' | 'resolved' | 'all'): boolean {
  const editor = reviewedEditor()
  if (!editor) return false
  const here = commentHere(editor)
  const comments =
    which === 'here'
      ? here
        ? [here]
        : []
      : commentsOf(editor.state.doc).filter(({ resolved }) => which === 'all' || resolved)
  if (!comments.length) {
    say(which === 'here' ? 'Put the cursor in a commented text.' : 'There are no comments.')
    return false
  }
  return editor.commands.deleteWordComments(comments.map(({ id }) => id))
}

export async function deleteAllComments(): Promise<boolean> {
  const editor = reviewedEditor()
  const count = editor ? commentsOf(editor.state.doc).length : 0
  if (!count) return deleteComments('all')
  const isSure = await openConfirmModal({
    title: t('Delete all comments?'),
    message: t('{count} comments and their replies will be deleted.', { count }),
    confirmText: t('Delete'),
    cancelText: t('Cancel'),
    destructive: true
  })
  return isSure && deleteComments('all')
}

export function openReview(tab: 'changes' | 'comments'): void {
  _$_reviewTab.set(tab)
  openPane('review')
}

/* ---- Reading aloud ---- */

let isReading = false
/** Reads the selection, or the text from the cursor on. A second time stops it. */
export function readAloud(): boolean {
  const editor = reviewedEditor()
  const speech = window.speechSynthesis
  if (!editor || !speech) return false
  if (isReading || speech.speaking) {
    speech.cancel()
    isReading = false
    return true
  }
  const { doc, selection } = editor.state
  const end = selection.empty ? doc.content.size : selection.to
  const text = doc.textBetween(selection.from, end, '\n', ' ').trim()
  if (!text) {
    say('There is no text to read from here.')
    return false
  }
  const language = _$_documentEditorsList.getActiveSync()?.document?.config?.language
  // Some voices stop after a while in a long text: one paragraph at a time.
  const parts = text.split(/\n+/).filter((part) => part.trim())
  parts.forEach((part, i) => {
    const utterance = new SpeechSynthesisUtterance(part)
    if (language) utterance.lang = language
    if (i === parts.length - 1) utterance.onend = () => (isReading = false)
    utterance.onerror = () => (isReading = false)
    speech.speak(utterance)
  })
  isReading = true
  return true
}
