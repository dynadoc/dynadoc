// What the + button, the pane of files and the tabs offer for the files of a document.

import { get } from 'svelte/store'
import { _ } from 'svelte-i18n'
import toast from 'svelte-hot-french-toast'
import { openAlertModal } from '../../stores/alertModal.store'
import {
  _$_documentFileDialog,
  _$_documentFilesDialog,
  documentFilesChanged,
  type DocumentRoot
} from '../../stores/documentFiles.store'
import { _$_documentEditorsList } from '../../stores/editor.store'
import type { DocumentEditorModel } from '../../models/Document'
import EditorCommonUtils from '../../utils/common.utils'
import { nodeApi } from '../../utils/shims/node'
import { TreeActions, type FileNode } from '../../utils/treeActions'
import { addFilesTo, namesIn } from './newFile'
import { isInside, translationOf } from './documentFiles'
import Utils from '../../utils/Utils'
import { readFromFiles } from './undoDelete'

/** The document of a tab; null for a file that is in none. */
export function rootOf(tab?: DocumentEditorModel | null): DocumentRoot | null {
  const document = tab?.document
  return document?.cachePath ? { root: document.cachePath, name: document.getDocumentName() } : null
}

export const activeRoot = (): DocumentRoot | null => rootOf(_$_documentEditorsList.getActiveSync())

export function askNewFile(folder?: string, mode: 'file' | 'folder' = 'file'): void {
  const root = activeRoot()
  if (root) _$_documentFileDialog.set({ ...root, mode, folder })
}

export function askRename(root: DocumentRoot, item: FileNode): void {
  _$_documentFileDialog.set({ ...root, mode: 'rename', item })
}

export const showFiles = (): void => _$_documentFilesDialog.set(activeRoot())

/** A translation is the main page in another language: it opens in the tab of that page. */
export async function openChild(path: string): Promise<void> {
  const { basename, dirname, join } = nodeApi.path
  const folder = dirname(path)
  const isOfMainPage =
    translationOf(basename(path)) &&
    _$_documentEditorsList.getList().some((tab) => tab.document?.cachePath === folder)
  if (!isOfMainPage) return EditorCommonUtils.addNewDocumentEditor(path, null)
  const main = join(folder, Utils.MAIN_DOCUMENT_FILE)
  await EditorCommonUtils.addNewDocumentEditor(main, null)
  _$_documentEditorsList.refreshTranslations(folder)
  const tab = _$_documentEditorsList.getActiveSync()
  if (tab) _$_documentEditorsList.setActiveTranslation(tab.id, path)
}

function pickFiles(): Promise<File[]> {
  const input = document.createElement('input')
  input.type = 'file'
  input.multiple = true
  return new Promise((resolve) => {
    input.onchange = () => resolve(Array.from(input.files || []))
    input.oncancel = () => resolve([])
    input.click()
  })
}

/** Files of the computer or the phone, put into a folder of the document. */
export async function addFiles(folder = activeRoot()?.root, files?: File[]): Promise<string[]> {
  if (!folder) return []
  const t = get(_)
  const chosen = files ?? (await pickFiles())
  if (!chosen.length) return []
  try {
    const added = await addFilesTo(folder, chosen)
    documentFilesChanged(folder)
    toast.success(t('{count} files added to the document.', { values: { count: added.length } }))
    return added
  } catch (error) {
    console.error('Files could not be added', error)
    await openAlertModal({
      title: t('Add files'),
      message: t('These files could not be added to the document.')
    })
    documentFilesChanged(folder)
    return []
  }
}

/** The file of a tab, as the lists of files know it. */
export function itemOfTab(tab: DocumentEditorModel): FileNode {
  const path = tab.document.path
  return {
    name: nodeApi.path.basename(path),
    path,
    isFolder: false,
    isMainFile: !tab.document.isFilePartOfAParentDocument()
  }
}

export async function duplicateChild(item: FileNode, open = true): Promise<void> {
  const path = await TreeActions.duplicateItem(item, { onRefresh: documentFilesChanged })
  if (path && open && !item.isFolder) await openChild(path)
}

/** Gives a file or a folder another place or name in its document; its tabs follow. */
export async function relocate(item: FileNode, path: string): Promise<void> {
  // What was typed a moment ago goes to the old place, which is about to go.
  await Utils.flushPendingWrites().catch(() => undefined)
  await readFromFiles({ ...item, to: path })
  await nodeApi.fsPromises.rename(item.path, path)
  if (!item.isFolder) await TreeActions.transferSidecars(item.path, path, false, false)
  TreeActions.updateEditorsAfterMove(item.path, path, false)
}

/** Moves files and folders into a folder of the same document. */
export async function moveInto(folder: string, items: FileNode[]): Promise<void> {
  const { join, dirname } = nodeApi.path
  const t = get(_)
  const taken = (await namesIn(folder)).map((name) => name.toLowerCase())
  const refused: string[] = []
  for (const item of items) {
    if (item.isMainFile || dirname(item.path) === folder || isInside(item.path, folder)) continue
    if (taken.includes(item.name.toLowerCase())) {
      refused.push(item.name)
      continue
    }
    try {
      await relocate(item, join(folder, item.name))
      taken.push(item.name.toLowerCase())
    } catch (error) {
      console.error('A file could not be moved', error)
      refused.push(item.name)
    }
  }
  documentFilesChanged(folder)
  if (refused.length) {
    await openAlertModal({
      title: t('Move'),
      message: t('Not moved, the folder already has a file of this name: {names}', {
        values: { names: refused.join(', ') }
      })
    })
  }
}

export const deleteChildren = (items: FileNode[]): Promise<boolean> =>
  TreeActions.deleteMany(items, (folder) => {
    documentFilesChanged(folder)
    // The languages above the page come and go with their files.
    const translation = items.find((item) => translationOf(item.name))
    if (translation) {
      _$_documentEditorsList.refreshTranslations(nodeApi.path.dirname(translation.path))
    }
  })
