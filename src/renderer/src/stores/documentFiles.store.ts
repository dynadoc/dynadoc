import { writable } from 'svelte/store'

/** Folders of a document whose content changed: the lists of files read them again. */
export const _$_documentFilesChange = writable<{ folder: string; tick: number }>({
  folder: '',
  tick: 0
})

export const documentFilesChanged = (folder = ''): void =>
  _$_documentFilesChange.update(({ tick }) => ({ folder, tick: tick + 1 }))

/** The document whose files are shown or changed. */
export type DocumentRoot = { root: string; name: string }

export type DocumentFileRequest = DocumentRoot & {
  mode: 'file' | 'folder' | 'rename'
  /** Where the new file goes at first. */
  folder?: string
  item?: { name: string; path: string; isFolder: boolean; isMainFile?: boolean }
}

/** The dialog that makes or renames a file of a document; null when it is closed. */
export const _$_documentFileDialog = writable<DocumentFileRequest | null>(null)
/** The dialog with all the files of a document; null when it is closed. */
export const _$_documentFilesDialog = writable<DocumentRoot | null>(null)
