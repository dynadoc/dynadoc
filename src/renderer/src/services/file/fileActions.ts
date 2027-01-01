// What the File menu, the menu of the desktop and the keyboard ask for.

import { get } from 'svelte/store'
import { _ } from 'svelte-i18n'
import { openAlertModal } from '../../stores/alertModal.store'
import { openSealOptionsModal } from '../../stores/sealOptionsModal.store'
import { openShareModal } from '../../stores/shareModal.store'
import { _$_documentEditorsList } from '../../stores/editor.store'
import { isSecureLeaseAvailable, notifySecureLeaseRequired } from '../../stores/secureLease.store'
import Platform from '../../libs/platform'
import EditorCommonUtils from '../../utils/common.utils'
import Utils from '../../utils/Utils'
import { nodeApi } from '../../utils/shims/node'
import type { DocumentContentType, DocumentEditorModel, DocumentModel } from '../../models/Document'
import { _$_recentDocuments, type RecentDocumentEntry } from '../../stores/common.store'
import { openConfirmModal } from '../../stores/confirmModal.store'
import { baseName, userPath } from './recentDocuments'
import { saveActiveDocument } from '../save/savePipeline.service'
import { mainTabOf } from '../document/documentFiles'

const t = (key: string, values?: Record<string, string | number>): string => get(_)(key, { values })

export const activeEditor = (): DocumentEditorModel | null =>
  _$_documentEditorsList.getActiveSync?.() || null

export const PROBLEMS_PAGE = 'https://github.com/dynadoc/dynadoc/issues/new/choose'

const withoutDot = (extensions: string[]): string[] =>
  extensions.map((extension) => extension.replace(/^\./, ''))

export const OPENABLE = {
  dynadoc: withoutDot(Object.values(Utils.DYNADOC_EXTENSIONS)),
  documents: ['docx', 'odt', 'pptx', 'odp', 'xlsx', 'xls', 'csv', 'pdf', 'html', 'htm', 'md', 'txt']
}

export async function newDocument(type: DocumentContentType = 'text'): Promise<void> {
  await EditorCommonUtils.addNewDocumentEditor(null, null, undefined, type, 'default')
}

export async function openFromDisk(): Promise<void> {
  const paths = await window.api.openDialogFiles([
    { name: t('All documents'), extensions: [...OPENABLE.dynadoc, ...OPENABLE.documents] },
    { name: 'Dynadoc', extensions: OPENABLE.dynadoc },
    { name: t('All Files'), extensions: ['*'] }
  ])
  for (const path of Array.isArray(paths) ? paths : paths ? [paths] : []) {
    await EditorCommonUtils.openDocumentFromInput(path, { parentPath: null })
  }
}

export async function openSharedLink(): Promise<void> {
  const text = await EditorCommonUtils.readFromClipboard()
    .then((content) => content.text || '')
    .catch(() => '')
  await EditorCommonUtils.openSharedLinkPrompt(text)
}

async function rememberWhereItIs(): Promise<void> {
  // The list keeps the place a document was opened from: a new one has none
  // until it is saved.
  EditorCommonUtils.recordRecentDocument(activeEditor()?.document)
}

export async function save(): Promise<void> {
  if (await saveActiveDocument()) await rememberWhereItIs()
}

export async function saveAs(): Promise<void> {
  await saveElsewhere({ saveAs: true })
}

/** The file it was saved in before stays in the list of recent documents. */
async function saveElsewhere(options: Parameters<typeof saveActiveDocument>[0]): Promise<void> {
  const doc = activeEditor()?.document
  const before = (get(_$_recentDocuments) || []).find((entry) => entry.id === doc?.uuid)
  const isFile = Platform.isDesktopPlatform && !!doc && !doc.isUnsavedDocument()
  if (!(await saveActiveDocument(options))) return
  await rememberWhereItIs()
  const path = before && isFile ? userPath(before) : ''
  if (!before || !path || path === activeEditor()?.document?.getUserFile()) return
  _$_recentDocuments.update((list) => [
    ...list.slice(0, 1),
    { ...before, id: path, path, parentPath: null, sourcePath: null },
    ...list.slice(1)
  ])
}

export async function saveProtected(): Promise<void> {
  if (!isSecureLeaseAvailable()) {
    await notifySecureLeaseRequired(
      'Secure saving is currently unavailable. Please renew your secure writing license.'
    )
    return
  }
  const options = await openSealOptionsModal(activeEditor()?.document?.getDocumentName() || '')
  if (!options) return
  await saveElsewhere({ saveAs: true, saveAsSecured: true, require2fa: options.require2fa })
}

export async function share(): Promise<void> {
  // The document, from whichever of its files is in front.
  const active = activeEditor()
  const doc = (mainTabOf(_$_documentEditorsList.getList(), active) ?? active)?.document
  if (!doc?.path) return
  await openShareModal({
    path: doc.path,
    name: doc.name || t('Document'),
    source: 'disk',
    targetType: 'document',
    docUuid: doc.uuid
  })
}

export async function closeDocument(): Promise<void> {
  const active = activeEditor()
  if (!active?.id) return
  // On the web and on phones everything is saved as it is typed.
  if (Platform.isDesktopPlatform && !(await EditorCommonUtils.confirmCloseIfUnsaved(active))) return
  _$_documentEditorsList.closeTab(active.id)
}

/**
 * Opens a document of the list. Its working copy may be gone or belong to another
 * file by now, so it is opened by the file of the user.
 */
export async function openRecent(entry: RecentDocumentEntry): Promise<void> {
  const file = userPath(entry)
  const isOnDisk = Platform.isDesktopPlatform && !entry.remotePath && !entry.remoteRef
  if (
    isOnDisk &&
    !(await nodeApi.fsPromises.exists(file)) &&
    !(await nodeApi.fsPromises.exists(entry.path))
  ) {
    const isForgotten = await openConfirmModal({
      title: t('This document cannot be found'),
      message: t('“{name}” was moved, renamed or deleted.', { name: baseName(file) }),
      confirmText: t('Remove from the list'),
      cancelText: t('Cancel')
    })
    if (isForgotten) {
      _$_recentDocuments.update((list) => list.filter((item) => item.id !== entry.id))
    }
    return
  }
  if (isOnDisk && (await nodeApi.fsPromises.exists(file))) {
    await EditorCommonUtils.openDocumentFromInput(file, { parentPath: null })
    return
  }
  await EditorCommonUtils.openDocumentFromInput(entry.path, {
    parentPath: entry.parentPath || null
  })
}

export type ExportFormat =
  'pdf' | 'docx' | 'odt' | 'pptx' | 'odp' | 'xlsx' | 'picture' | 'print' | 'markdown'

// Each converter is loaded when it is used.
export async function exportDocument(format: ExportFormat): Promise<void> {
  if (format === 'pdf' || format === 'picture' || format === 'print') {
    const { promptAndExport } = await import('../export/editorExport.service')
    await promptAndExport(format)
    return
  }
  if (format === 'markdown') {
    const { exportSelectionToFile } = await import('../export/editorExport.service')
    await exportSelectionToFile({ format, scope: 'document' })
    return
  }
  if (format === 'xlsx') {
    const { promptAndExportActiveSheet } = await import('../export/spreadsheetExchange.service')
    await promptAndExportActiveSheet()
    return
  }
  if (format === 'pptx' || format === 'odp') {
    const { getSlideDeckApi } =
      await import('../../extensions/tiptap/CustomSlideExtension/stores/slide.store')
    const api = getSlideDeckApi()
    const deck = api?.getActiveDeck()
    if (api?.exportPptx && deck) await api.exportPptx(deck.editor, deck.editorId, undefined, format)
    else {
      await openAlertModal({
        title: t('Export failed'),
        message: t('Open the presentation to export it.')
      })
    }
    return
  }
  const exporter = await import('../export/docxExport.service')
  const options = { promptSelection: true }
  if (format === 'odt') await exporter.exportActiveEditorToOdt(options)
  else await exporter.exportActiveEditorToDocx(options)
}

export async function exportSelection(format: 'html' | 'markdown' | 'txt'): Promise<void> {
  const { exportSelectionToFile } = await import('../export/editorExport.service')
  await exportSelectionToFile({ format })
}

export async function exportTables(
  format: 'csv' | 'markdown' | 'html',
  scope: 'all' | 'selected'
): Promise<void> {
  const { exportTablesToFile } = await import('../export/editorExport.service')
  await exportTablesToFile({ format, scope })
}

/** The file of the user that holds this document, or '' before the first save. */
export function savedPath(doc: DocumentModel | null | undefined, cacheDir: string): string {
  const path = doc?.getUserFile?.() || ''
  const plain = (value: string): string => value.replace(/\\/g, '/')
  return cacheDir && plain(path).startsWith(plain(cacheDir)) ? '' : path
}

export type FolderFile = { path: string; folder: string }

/** The documents of a folder, without blocking the application while it reads. */
export async function documentsIn(
  root: string,
  isCurrent: () => boolean,
  limit = 500
): Promise<{ files: FolderFile[]; isCut: boolean }> {
  const wanted = new Set([...OPENABLE.dynadoc, ...OPENABLE.documents])
  const { fsPromises, path } = nodeApi
  const files: FolderFile[] = []
  const waiting: { folder: string; depth: number }[] = [{ folder: root, depth: 0 }]
  while (waiting.length && isCurrent()) {
    const { folder, depth } = waiting.shift() as { folder: string; depth: number }
    let entries: { name: string; isDirectory?: () => boolean; isFolder?: boolean }[] = []
    try {
      entries = await fsPromises.readdir(folder, { withFileTypes: true })
    } catch {
      // A folder that cannot be read is left out.
      continue
    }
    for (const entry of entries) {
      const { name } = entry
      if (!name || name.startsWith('.') || name.startsWith('~$') || name === 'node_modules')
        continue
      const full = path.join(folder, name)
      const isFolder =
        typeof entry.isDirectory === 'function' ? entry.isDirectory() : entry.isFolder
      if (isFolder) {
        if (depth < 6) waiting.push({ folder: full, depth: depth + 1 })
      } else if (wanted.has(path.extname(name).slice(1).toLowerCase())) {
        if (files.length >= limit) return { files, isCut: true }
        files.push({ path: full, folder })
      }
    }
  }
  return { files, isCut: false }
}
