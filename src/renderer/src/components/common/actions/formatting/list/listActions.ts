/** What the ribbon, the bar above a selection, the menus and the dialog do with lists. */
import type { Editor } from '@tiptap/core'
import { get, writable } from 'svelte/store'
import {
  defaultStyle,
  levelStyle,
  MAX_LEVELS,
  ownNumber,
  type LevelStyle,
  type ListKind,
  type ListLevels
} from '../../../../../extensions/tiptap/CustomListStyleExtension/listLevels'
import type { ItemNumber } from '../../../../../extensions/tiptap/CustomListStyleExtension/listNumbering'
import {
  canContinue,
  currentItem
} from '../../../../../extensions/tiptap/CustomListStyleExtension/listStructure'
import { _$_wysiwygEditorsList } from '../../../../../stores/editor.store'
import { executeEditorCommand } from '../commands/GenericFormatingEditorCommands.svelte'

export type StyledKind = 'orderedList' | 'bulletList'

/** A style of a library: `text` has `%` for the number. Null takes the list away. */
export type LibraryStyle = Pick<LevelStyle, 'format' | 'text'>

export interface ListContext {
  item: ItemNumber | null
  kind: ListKind | null
  level: number
  canContinue: boolean
}

const activeEditor = (): Editor | null => _$_wysiwygEditorsList.getActiveEntry?.()?.editor ?? null

export function listContext(): ListContext {
  const editor = activeEditor()
  const item = editor ? currentItem(editor.state) : null
  return {
    item,
    kind: (item?.list.type.name as ListKind) ?? null,
    level: item?.level ?? 0,
    canContinue: editor ? canContinue(editor.state) : false
  }
}

/** The style each button gives with a click: the last one picked, as in WPS. */
const recent = writable<Record<StyledKind, LibraryStyle | null>>({
  orderedList: null,
  bulletList: null
})

const placed = ({ format, text }: LibraryStyle, level: number): LibraryStyle => ({
  format,
  text: format ? ownNumber(text, level) : text
})

export function pickStyle(kind: StyledKind, style: LibraryStyle | null): void {
  if (!style) {
    executeEditorCommand('removeList')
    return
  }
  recent.update((styles) => ({ ...styles, [kind]: style }))
  executeEditorCommand('setListStyle', kind, (level: number, current?: LevelStyle) => ({
    ...current,
    ...placed(style, level)
  }))
}

export function pickLevels(kind: StyledKind, levels: ListLevels): void {
  executeEditorCommand('setListLevels', kind, levels)
}

export function clickList(kind: StyledKind): void {
  const style = get(recent)[kind]
  if (style && listContext().kind === null) pickStyle(kind, style)
  else executeEditorCommand(kind === 'orderedList' ? 'toggleOrderedList' : 'toggleBulletList')
}

/** True when the item of the cursor looks like `style`. */
export function isCurrent(context: ListContext, kind: StyledKind, style: LibraryStyle): boolean {
  if (context.kind !== kind || !context.item) return false
  const { format, text } = context.item.style
  const wanted = placed(style, context.level)
  return text === wanted.text && (kind === 'bulletList' || format === wanted.format)
}

/** Every level of the list of the cursor, or of `levels`, with nothing left out. */
export function allStyles(
  kind: StyledKind,
  context: ListContext,
  levels?: ListLevels
): LevelStyle[] {
  const part = kind === 'orderedList' ? 'number' : 'bullet'
  return Array.from({ length: MAX_LEVELS }, (_value, level) => {
    const chosen = levels?.[level]?.[part]
    if (chosen) return chosen
    const { item } = context
    if (!levels && item && item.list.type.name === kind) {
      return levelStyle(item.root, item.list, level)
    }
    return defaultStyle(kind, level)
  })
}
