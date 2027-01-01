import { createUiPersistedStore } from './uiPersistence'
import type { PasteMode } from '../services/clipboard/clipboardData'

/** How Ctrl+V and the Paste button paste: "Set Default Paste" in the menu. */
export const _$_pasteMode = createUiPersistedStore<PasteMode>('ui:pasteMode', 'source')
