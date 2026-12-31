import { writable } from 'svelte/store'

export type ListDialogView = 'bullets' | 'numbers' | 'outline' | 'indents' | 'value'

/** The list dialog that is open. */
export const _$_listDialog = writable<ListDialogView | null>(null)
