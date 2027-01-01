import { writable } from 'svelte/store'

export type TableDialogView =
  | 'insert'
  | 'properties'
  | 'borders'
  | 'split'
  | 'deleteCells'
  | 'insertCells'
  | 'sort'
  | 'formula'
  | 'sheets'
  | 'toText'
  | 'toTable'

/** The table dialog that is open. */
export const _$_tableDialog = writable<TableDialogView | null>(null)
