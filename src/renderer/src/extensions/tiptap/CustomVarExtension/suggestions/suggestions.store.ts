import { writable } from 'svelte/store'

type VariableSuggestionsState = { open: boolean; folder: string }

/** Kept apart from the scan and the modal, which load on first use. */
export const _$_variableSuggestions = writable<VariableSuggestionsState>({
  open: false,
  folder: ''
})

/** Looks for repeated values in the documents of `folder`, and lists them. */
export function openVariableSuggestions(folder: string): void {
  _$_variableSuggestions.set({ open: true, folder })
}
