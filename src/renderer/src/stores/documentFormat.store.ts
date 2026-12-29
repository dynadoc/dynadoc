import { get } from 'svelte/store'
import { createUiPersistedStore } from './uiPersistence'

/**
 * Whether new `.xddoc` files, and older ones when they are saved, use the
 * format 2 (docs/FILE_FORMAT.md).
 *
 * Off by default: versions of Dynadoc before this one cannot show such a file,
 * so the people it is sent to must have updated first. A file that already is
 * in format 2 stays in it either way.
 */
export const _$_useNewFormat = createUiPersistedStore<boolean>('documentFormat.useNew', false)

export const usesNewFormat = (): boolean => get(_$_useNewFormat) === true
