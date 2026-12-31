import { writable } from 'svelte/store'

export type FindBarState = {
  open: boolean
  replaceOpen: boolean
  focusRequest: number // changes each time the bar is asked for, even when already open
  query: string
  caseSensitive: boolean
  wholeWord: boolean
  ignoreAccents: boolean
  currentIdx: number
  totalCount: number
  lockedCount: number // matches that cannot be replaced, among totalCount
}

export const _$_findBar = writable<FindBarState>({
  open: false,
  replaceOpen: false,
  focusRequest: 0,
  query: '',
  caseSensitive: false,
  wholeWord: false,
  ignoreAccents: false,
  currentIdx: 0,
  totalCount: 0,
  lockedCount: 0
})

/** Opens the find bar with its replace row, or brings the keyboard back to it. */
export function openReplaceBar(): void {
  _$_findBar.update((s) => ({
    ...s,
    open: true,
    replaceOpen: true,
    focusRequest: s.focusRequest + 1
  }))
}
