/** What the ribbon, the pane and the texts themselves do with protected text. */
import type { Editor } from '@tiptap/core'
import type { Fragment, Node as PMNode } from '@tiptap/pm/model'
import { v4 as uuid } from 'uuid'
import { coverableRanges, takeText, textOf, type TextRange } from '../coveredText/coveredText'
import { isSealed, openTexts, sealTexts } from './securedCrypto'

export const SHIELD = 'shield'

export type SecuredScope = 'selection' | 'word' | 'sentence' | 'paragraph' | 'section' | 'document'
export type ShieldMethod = 'blur' | 'lock' | 'hidden'

export interface ProtectOptions {
  scope?: SecuredScope
  look?: ShieldMethod
  /** Seals the text. Without one the text is only covered. */
  password?: string
  /** Helps to remember the password, for everyone to read. */
  hint?: string
  /** What the text is about, for everyone to read. */
  label?: string
  author?: string
}

export interface ProtectResult {
  done: number
  /** Pictures and code in the range, which stay as they are. */
  skipped: number
}

/** A text that is open, here and for this person only: never in the document. */
export interface OpenedText {
  content: unknown
  value: string
}

export interface ShieldStorage {
  opened: Map<string, OpenedText>
  listeners: Set<() => void>
  timer: ReturnType<typeof setTimeout> | undefined
}

/** A text opened with a password does not stay open on a desk. */
const LOCK_AGAIN_MS = 10 * 60_000

const storageOf = (editor: Editor): ShieldStorage =>
  (editor.storage as unknown as Record<string, ShieldStorage>)[SHIELD]

const keyOf = (node: PMNode): string => String(node.attrs.id || node.attrs.value)

export const needsPassword = (node: PMNode): boolean =>
  Boolean(node.attrs.securityMethod) || isSealed(node.attrs.value)

const shieldAt = (editor: Editor, pos: number): PMNode | null => {
  const node = editor.state.doc.nodeAt(pos)
  return node?.type.name === SHIELD ? node : null
}

export function listProtected(editor: Editor): { pos: number; node: PMNode }[] {
  const found: { pos: number; node: PMNode }[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === SHIELD) found.push({ pos, node })
  })
  return found
}

/** The text as it is when it is open, or null. */
export const openedText = (editor: Editor, node: PMNode): OpenedText | null =>
  storageOf(editor)?.opened.get(keyOf(node)) ?? null

/** Tells when a text is opened or closed. Returns the way to stop. */
export function onOpened(editor: Editor, listener: () => void): () => void {
  const { listeners } = storageOf(editor)
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const changed = (editor: Editor): void => storageOf(editor).listeners.forEach((listen) => listen())

const WORD = /[\p{L}\p{N}\p{M}_'’-]+/gu
const SENTENCE = /[^.!?。！？]+[.!?。！？]*/gu

/** What a scope is, around the caret or the selection. */
export function scopeRange(doc: PMNode, from: number, to: number, scope: SecuredScope): TextRange {
  if (scope === 'document') return { from: 0, to: doc.content.size }
  if (scope === 'selection') return { from, to }
  const $from = doc.resolve(from)
  const $to = doc.resolve(to)
  if (scope === 'section') {
    // From the heading above to the next one that is not under it.
    const first = $from.index(0)
    let start = first
    while (start > 0 && doc.child(start).type.name !== 'heading') start -= 1
    const level = doc.maybeChild(start)?.attrs.level ?? 0
    let end = $to.index(0) + 1
    while (end < doc.childCount) {
      const next = doc.child(end)
      if (next.type.name === 'heading' && (!level || next.attrs.level <= level)) break
      end += 1
    }
    let at = 0
    const range = { from: 0, to: doc.content.size }
    doc.forEach((_node, offset, index) => {
      if (index === start) range.from = offset
      if (index === end) range.to = offset
      at = index
    })
    return at < end ? { ...range, to: doc.content.size } : range
  }
  if (!$from.parent.isTextblock || !$to.parent.isTextblock) return { from, to }
  const blockStart = $from.start()
  const blockEnd = $to.end()
  if (scope === 'paragraph') return { from: blockStart, to: blockEnd }
  // One letter for each thing in the line, so that places stay right.
  const edge = (position: number, side: 'from' | 'to'): number => {
    const $pos = doc.resolve(position)
    const text = doc.textBetween($pos.start(), $pos.end(), '\n', '\n')
    const offset = position - $pos.start()
    for (const match of text.matchAll(scope === 'word' ? WORD : SENTENCE)) {
      const lead = match[0].length - match[0].trimStart().length
      const start = match.index + lead
      const end = match.index + match[0].length
      if (offset >= match.index && offset <= end) {
        return $pos.start() + (side === 'from' ? start : end)
      }
    }
    return position
  }
  return { from: edge(from, 'from'), to: edge(to, 'to') }
}

const packed = (taken: OpenedText): string => JSON.stringify({ dynadoc: 1, ...taken })

const unpacked = (text: string): OpenedText => {
  try {
    const { dynadoc, content, value } = JSON.parse(text)
    if (dynadoc) return { content, value: String(value ?? '') }
  } catch {
    // Sealed before the formatting was kept: the text alone.
  }
  return { content: null, value: text }
}

/** The size of a sealed text is known roughly only. */
const sizeOf = (value: string, isSecret: boolean): number =>
  isSecret ? Math.ceil(value.length / 10) * 10 : value.length

export async function protectText(
  editor: Editor,
  options: ProtectOptions = {}
): Promise<ProtectResult> {
  const { scope = 'selection', look = 'lock', password = '', hint = '', label = '' } = options
  // Sealing takes a moment, and someone else may be typing: then it starts again.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { doc, selection, schema } = editor.state
    const range = scopeRange(doc, selection.from, selection.to, scope)
    const { ranges, skipped } = coverableRanges(doc, range.from, range.to, SHIELD)
    if (!ranges.length || !editor.isEditable) return { done: 0, skipped }
    const taken = ranges.map((one) => takeText(doc, one))
    const sealed = password ? await sealTexts(taken.map(packed), password) : null
    if (editor.isDestroyed) return { done: 0, skipped }
    if (editor.state.doc !== doc) continue
    const { tr } = editor.state
    const at = new Date().toISOString()
    for (let i = ranges.length - 1; i >= 0; i -= 1) {
      const node = schema.nodes[SHIELD].create({
        id: uuid(),
        value: sealed ? sealed[i] : taken[i].value,
        content: sealed ? null : taken[i].content,
        shieldMethod: look,
        securityMethod: sealed ? 'password' : null,
        originalValueLength: sizeOf(taken[i].value, Boolean(sealed)),
        author: options.author ?? null,
        hint,
        label,
        at
      })
      tr.replaceWith(ranges[i].from, ranges[i].to, node)
    }
    editor.view.dispatch(tr.scrollIntoView())
    // The limits of the document, or its restrictions, may have refused it.
    return { done: editor.state.doc === doc ? 0 : ranges.length, skipped }
  }
  return { done: 0, skipped: 0 }
}

/** Shows a text that has no password, here only. */
export function reveal(editor: Editor, pos: number): boolean {
  const node = shieldAt(editor, pos)
  if (!node || needsPassword(node)) return false
  const { content, value } = node.attrs
  storageOf(editor).opened.set(keyOf(node), { content, value })
  changed(editor)
  return true
}

/** Opens every text that this password opens. Returns how many. */
export async function unlock(editor: Editor, password: string): Promise<number> {
  const locked = listProtected(editor).filter(({ node }) => isSealed(node.attrs.value))
  const texts = await openTexts(
    locked.map(({ node }) => node.attrs.value),
    password
  )
  if (editor.isDestroyed) return 0
  const storage = storageOf(editor)
  let count = 0
  texts.forEach((text, i) => {
    if (text === null) return
    storage.opened.set(keyOf(locked[i].node), unpacked(text))
    count += 1
  })
  if (count) {
    clearTimeout(storage.timer)
    storage.timer = setTimeout(() => lockAgain(editor), LOCK_AGAIN_MS)
    changed(editor)
  }
  return count
}

/** Covers a text again, or all of them. */
export function lockAgain(editor: Editor, pos?: number): void {
  if (editor.isDestroyed) return
  const { opened } = storageOf(editor)
  const node = pos === undefined ? null : shieldAt(editor, pos)
  if (node) opened.delete(keyOf(node))
  else if (pos === undefined) opened.clear()
  changed(editor)
}

/** The text in a protected node: null while it is locked. */
function plainText(editor: Editor, node: PMNode): OpenedText | null {
  const open = openedText(editor, node)
  if (open) return open
  if (needsPassword(node)) return null
  return { content: node.attrs.content, value: node.attrs.value }
}

export function fragmentOf(editor: Editor, node: PMNode): Fragment | null {
  const text = plainText(editor, node)
  return text && textOf(editor.schema, { ...text, marks: node.attrs.marks })
}

/** Puts the text back in the document. One that is locked has to be opened first. */
export function unprotect(editor: Editor, pos: number): boolean {
  const node = shieldAt(editor, pos)
  const content = node && fragmentOf(editor, node)
  if (!node || !content || !editor.isEditable) return false
  editor.view.dispatch(editor.state.tr.replaceWith(pos, pos + node.nodeSize, content))
  return true
}

export function updateProtected(
  editor: Editor,
  pos: number,
  attrs: { shieldMethod?: ShieldMethod; label?: string }
): boolean {
  const node = shieldAt(editor, pos)
  if (!node || !editor.isEditable) return false
  editor.view.dispatch(
    editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }, node.marks)
  )
  return true
}

/** Gives a text another password, its first one, or none. */
export async function changePassword(
  editor: Editor,
  pos: number,
  password: string,
  hint = ''
): Promise<boolean> {
  const node = shieldAt(editor, pos)
  const open = node && plainText(editor, node)
  if (!node || !open || !editor.isEditable) return false
  const content = textOf(editor.schema, { ...open, marks: node.attrs.marks }).toJSON()
  const text: OpenedText = { content, value: open.value }
  const sealed = password ? (await sealTexts([packed(text)], password))[0] : null
  // It may have moved meanwhile.
  const now = listProtected(editor).find((entry) => keyOf(entry.node) === keyOf(node))
  if (!now) return false
  const attrs = {
    ...now.node.attrs,
    id: uuid(),
    value: sealed ?? text.value,
    content: sealed ? null : text.content,
    marks: [],
    securityMethod: sealed ? 'password' : null,
    originalValueLength: sizeOf(text.value, Boolean(sealed)),
    hint
  }
  storageOf(editor).opened.delete(keyOf(now.node))
  editor.view.dispatch(editor.state.tr.setNodeMarkup(now.pos, undefined, attrs, now.node.marks))
  changed(editor)
  return true
}
