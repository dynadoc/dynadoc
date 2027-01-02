import type { Editor, JSONContent } from '@tiptap/core'
import { generateHTML } from '@tiptap/html'
import { openExportOptionsModal } from '../../stores/exportOptionsModal.store'
import type { ExportPreset, ExportTarget } from '../../stores/exportOptionsModal.store'
import EditorExtensionHelpers from '../../utils/EditorExtensionHelpers'
import {
  defaultPaginationOptions,
  getPaginationImpactedExtensionOptions,
  type PaginationPlusOptions
} from '../../extensions/tiptap/utils/common.utils'
import { _$_documentEditorsList, _$_wysiwygEditorsList } from '../../stores/editor.store'
import { openAlertModal } from '../../stores/alertModal.store'
import { recordDocumentExport } from './exportTracking.service'
import toast from 'svelte-hot-french-toast'
import { _ as base_ } from 'svelte-i18n'
import { get } from 'svelte/store'
import { nodeApi } from '../../utils/shims/node'
import EditorCommonUtils from '../../utils/common.utils'
import Utils from '../../utils/Utils'
import Platform from '../../libs/platform'
import { htmlToMarkdown, tableToCsv, tableToMarkdown } from './markdown'
import { showExportToast } from './export.common.utils'
import { askWhereToExport, writeExport } from './exportFile'
import { _$_isReaderPreview } from '../../stores/documentView.store'
import { finalText } from '../../extensions/tiptap/CustomReviewExtension/changes'
import { readerContent } from '../../extensions/tiptap/coveredText/readerContent'
import { valueOfVariable } from '../../extensions/tiptap/CustomConditionExtension/conditionText'

// const nodeApi =
//   typeof window !== 'undefined' ? (window as any)?.api?.node || (window as any)?.node : null
// const fs = nodeApi?.fs
// const path = nodeApi?.path

const t = (key: string, options?: any) => get(base_)(key, options)

type ActiveEditorContext = {
  activeEntry: ReturnType<typeof _$_wysiwygEditorsList.getActiveEntry>
  activeDocument: ReturnType<typeof _$_documentEditorsList.getActiveSync>
}

type ExportImageOptions = {
  format?: 'png' | 'jpeg'
  quality?: number
  backgroundColor?: string
  watermarkText?: string
  watermarkOpacity?: number
  preset?: ExportPreset
  outputPath?: string
  openAfterExport?: boolean
  revealAfterExport?: boolean
  reasonLabel?: string
}

type ExportPdfOptions = {
  fileName?: string
  outputPath?: string
  selectionOnly?: boolean
  pageRanges?: string
  watermarkText?: string
  watermarkOpacity?: number
  preset?: ExportPreset
  openAfterExport?: boolean
  revealAfterExport?: boolean
  reasonLabel?: string
}

const IGNORE_SELECTORS = new Set([
  'handles',
  'node-view-controls',
  'node-view-control',
  'node-view-toolbar',
  'node-view-slide-toolbar',
  'node-view-slide-controls',
  'node-view-floating-toolbar',
  'node-view-resize-handles',
  'selection-toolbar',
  'bubble-menu',
  'floating-menu'
])

function getActiveEditorContext(): ActiveEditorContext | null {
  const activeEntry = _$_wysiwygEditorsList.getDisplayedEntry()
  const activeDocument = _$_documentEditorsList.getActiveSync?.()
  if (!activeEntry || !activeDocument) return null
  return { activeEntry, activeDocument }
}

function buildExtensions(context: ActiveEditorContext) {
  const paginationOptions: PaginationPlusOptions =
    context.activeDocument?.document?.config?.pagination || defaultPaginationOptions
  const impactedOptions = getPaginationImpactedExtensionOptions(
    paginationOptions,
    context.activeDocument.id
  )
  const editorExtensions = [
    ...EditorExtensionHelpers.getMainWysiwygExtensions(
      null,
      null,
      null,
      paginationOptions,
      impactedOptions,
      null
    )
  ]
  return editorExtensions
}

/**
 * What is taken from the screen is taken as readers see it, with the pages that
 * this makes. Returns the way back.
 */
async function showToReaders(editor: Editor): Promise<() => void> {
  const isSame = !editor.view.dom.querySelector(
    '.covered-note, .is-condition-off, .secured.is-open, [data-change], [data-block-change], .word-comment-highlight'
  )
  if (isSame || get(_$_isReaderPreview)) return () => {}
  _$_isReaderPreview.set(true)
  // The pages are made again a moment after the text has changed its size.
  await new Promise((resolve) => setTimeout(resolve, 600))
  return () => _$_isReaderPreview.set(false)
}

/** The document, or a part of it, without what its readers do not get. */
const forReaders = (content: JSONContent): JSONContent =>
  readerContent(content, (name) => valueOfVariable(name)) ?? {
    type: 'doc',
    content: [{ type: 'paragraph' }]
  }

function buildActiveEditorHtml(context: ActiveEditorContext, selectionOnly = false) {
  const editorExtensions = buildExtensions(context)
  const editor = context.activeEntry.editor
  if (selectionOnly) {
    const { from, to, empty } = editor.state.selection
    if (!empty) {
      const { doc } = editor.state
      const part = doc.type.create(null, doc.slice(from, to).content)
      return generateHTML(forReaders(finalText(part).toJSON()), editorExtensions)
    }
  }
  return generateHTML(forReaders(finalText(editor.state.doc).toJSON()), editorExtensions)
}

function resolveCaptureRoot(context: ActiveEditorContext): HTMLElement | null {
  const directRoot =
    context.activeEntry.editorHTMLElement ||
    context.activeEntry.editorHTMLContainer ||
    context.activeEntry.editor?.view?.dom
  if (!directRoot) return null
  return directRoot
}

export async function exportActiveEditorToPdf(options: ExportPdfOptions = {}) {
  const context = getActiveEditorContext()
  if (!context) {
    await openAlertModal({ title: 'Export failed', message: 'No active editor available.' })
    return null
  }

  const restore = await showToReaders(context.activeEntry.editor)
  try {
    EditorCommonUtils.toggleDocumentBodyLoading()
    const html = buildActiveEditorHtml(context, options.selectionOnly)
    const domRoot = resolveCaptureRoot(context)
    const preset = options.preset || 'print'
    const presetScale = preset === 'web' ? 0.92 : preset === 'high' ? 1.2 : 1
    const livePaginationOptions =
      (context.activeEntry?.editor?.storage?.PaginationPlus as PaginationPlusOptions | undefined) ||
      context.activeDocument?.document?.config?.pagination ||
      defaultPaginationOptions

    const watermarkText = options.watermarkText?.trim()
    const { exportTiptapToPdf } = await import('./pdfExport.service')
    const outputPath = await exportTiptapToPdf({
      editor: context.activeEntry.editor,
      // context.activeDocument,
      html,
      domRoot: domRoot || undefined,
      paginationOptions: livePaginationOptions,
      fileName: options.fileName || `${context.activeDocument?.document?.name || 'export'}.pdf`,
      outputPath: options.outputPath,
      selectionOnly: options.selectionOnly,
      watermarkText,
      watermarkOpacity: options.watermarkOpacity,
      printOptions: {
        scale: presetScale,
        pageRanges: options.pageRanges?.replace(/\s+/g, '')
      }
    })
    if (outputPath && context.activeDocument) {
      recordDocumentExport(context.activeDocument, {
        format: Utils.FILE_TYPES.pdf,
        target: Utils.FILE_TYPES.pdf,
        outputPath,
        selectionOnly: options.selectionOnly,
        scope: options.selectionOnly ? 'selection' : 'document'
      })
    }
    if (outputPath) {
      // toast.success(t('Exported PDF to {path}', { values: { path: outputPath } }))
      if (Platform.isDesktopPlatform) {
        // setLastExportDir(nodeApi.path.dirname(resolvedPath))
        const openFile = () => window.api.openFile(outputPath)
        const revealFile = () => window.api.openFile(nodeApi.path.dirname(outputPath))

        if (options.openAfterExport) openFile()
        else if (options.revealAfterExport) revealFile()

        showExportToast({
          title: t('The file is ready'),
          path: outputPath,
          onOpen: openFile,
          onReveal: revealFile
        })
      }
    }
    return outputPath
  } finally {
    restore()
    EditorCommonUtils.toggleDocumentBodyLoading()
  }
}

export async function exportActiveEditorToPicture(options: ExportImageOptions = {}) {
  const context = getActiveEditorContext()
  if (!context) {
    await openAlertModal({ title: 'Export failed', message: 'No active editor available.' })
    return null
  }

  const domRoot = resolveCaptureRoot(context)
  if (!domRoot) {
    await openAlertModal({ title: 'Export failed', message: 'Editor DOM not available.' })
    return null
  }

  const preset = options.preset || 'print'
  const format = options.format || 'png'
  const quality =
    typeof options.quality === 'number'
      ? options.quality
      : preset === 'web'
        ? 0.85
        : preset === 'high'
          ? 1
          : 0.95
  const backgroundColor = options.backgroundColor || '#ffffff'
  const scale = preset === 'web' ? 1 : preset === 'high' ? 3 : 2

  const { default: html2canvas } = await import('html2canvas')
  const restore = await showToReaders(context.activeEntry.editor)
  const canvas = await html2canvas(domRoot, {
    backgroundColor,
    scale,
    useCORS: true,
    ignoreElements: (element) => {
      if (!(element instanceof HTMLElement)) return false
      for (const selector of IGNORE_SELECTORS) {
        if (element.classList.contains(selector)) return true
      }
      return false
    }
  }).finally(restore)

  if (options.watermarkText) {
    applyCanvasWatermark(canvas, options.watermarkText, options.watermarkOpacity)
  }

  const blob: Blob | null = await new Promise((resolve) =>
    canvas.toBlob(resolve, format === 'jpeg' ? 'image/jpeg' : 'image/png', quality)
  )

  if (!blob) {
    await openAlertModal({ title: 'Export failed', message: 'Unable to render image.' })
    return null
  }

  const extension = format === 'jpeg' ? 'jpg' : 'png'
  const suggestedName = `${context.activeDocument?.document?.name || 'export'}.${extension}`
  const outputPath =
    options.outputPath ||
    (await askWhereToExport({
      title: 'Export to Picture',
      defaultPath: suggestedName,
      filters: [{ name: 'Images', extensions: [extension] }]
    }))

  if (!outputPath) return null

  const arrayBuffer = await blob.arrayBuffer()
  await writeExport(outputPath, new Uint8Array(arrayBuffer))
  if (context.activeDocument) {
    recordDocumentExport(context.activeDocument, {
      format: extension,
      target: 'picture',
      outputPath,
      scope: 'document'
    })
  }
  announceFile(outputPath)
  return outputPath
}

export async function printActiveEditor(options: ExportPdfOptions = {}, printOptions?: any) {
  // On the web the export is the browser's print dialog already.
  if (Platform.getPlatform() === Platform.SUPPORTED_PLATFORMS.web) {
    return exportActiveEditorToPdf(options)
  }
  const api = (window as any)?.api
  const tempRoot = api?.getCacheDir ? await api.getCacheDir() : null
  const tempDir = tempRoot
    ? nodeApi.path.join(tempRoot, 'prints')
    : nodeApi.path.join(nodeApi?.os.tmpdir?.() || '.', 'dynadoc-prints')
  await nodeApi.fsPromises.mkdir(tempDir, { recursive: true })
  const tempPath = nodeApi.path.join(tempDir, `print-${Date.now()}.pdf`)

  const outputPath = await exportActiveEditorToPdf({
    ...options,
    outputPath: tempPath
  })
  if (!outputPath) return null
  if (!api?.printFile) {
    await openAlertModal({
      title: 'Print failed',
      message: 'Printing is not available in this build.'
    })
    return null
  }
  await api.printFile(outputPath, printOptions)
  toast.success(t('Print job sent'))
  return outputPath
}

function resolveSelectionAvailable(context: ActiveEditorContext) {
  const { empty } = context.activeEntry.editor.state.selection
  return !empty
}

function resolveWatermarkDefaults(context: ActiveEditorContext) {
  const isSecured = Boolean(context.activeDocument?.document?.isSecured)
  const name = context.activeDocument?.document?.name || 'Document'
  return {
    watermarkEnabled: isSecured,
    watermarkText: isSecured ? `${name} • Secured` : ''
  }
}

function applyCanvasWatermark(canvas: HTMLCanvasElement, text: string, opacity: number = 0.12) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const width = canvas.width
  const height = canvas.height
  ctx.save()
  ctx.globalAlpha = opacity
  ctx.translate(width / 2, height / 2)
  ctx.rotate((-25 * Math.PI) / 180)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#111111'
  ctx.font = `${Math.max(32, Math.floor(width / 18))}px sans-serif`
  ctx.fillText(text, 0, 0)
  ctx.restore()
}

export async function promptAndExport(target: ExportTarget) {
  const context = getActiveEditorContext()
  if (!context) {
    await openAlertModal({ title: 'Export failed', message: 'No active editor available.' })
    return null
  }

  const selectionAvailable = resolveSelectionAvailable(context)
  const watermarkDefaults = resolveWatermarkDefaults(context)
  const isSecured = Boolean(context.activeDocument?.document?.isSecured)
  const modalResult = await openExportOptionsModal({
    target,
    title: target === 'print' ? 'Print' : 'Export',
    selectionAvailable,
    isSecured,
    documentName: context.activeDocument?.document?.name || 'Document',
    defaultPreset: target === 'picture' ? 'print' : 'print'
  })

  if (!modalResult) return null

  const fallbackWatermark = `${context.activeDocument?.document?.name || 'Document'} • Secured`
  const watermarkText =
    isSecured || modalResult.watermarkEnabled
      ? modalResult.watermarkText?.trim() || fallbackWatermark
      : ''
  const preset = modalResult.preset

  if (target === 'picture') {
    return exportActiveEditorToPicture({
      format: modalResult.pictureFormat || 'png',
      preset,
      watermarkText,
      watermarkOpacity: isSecured ? 0.14 : 0.1
    })
  }

  const pdfOptions: ExportPdfOptions = {
    preset,
    selectionOnly: modalResult.selectionOnly,
    pageRanges: modalResult.pageRanges,
    watermarkText
  }

  if (target === 'print') {
    return printActiveEditor(pdfOptions, {
      pageRanges: modalResult.pageRanges || undefined
    })
  }

  return exportActiveEditorToPdf(pdfOptions)
}

/** On the web the browser shows its own download. */
function announceFile(path: string): void {
  if (!Platform.isDesktopPlatform) {
    toast.success(t('The file is ready'))
    return
  }
  showExportToast({
    title: t('The file is ready'),
    path,
    onOpen: () => window.api.openFile(path),
    onReveal: () => window.api.openFile(nodeApi.path.dirname(path))
  })
}

type TableExportScope = 'selected' | 'all'

function extractTables(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  // The text of a table inside a cell belongs to that cell.
  return Array.from(doc.querySelectorAll('table')).filter(
    (table) => !table.parentElement?.closest('table')
  )
}

/** The selection, or the whole document, as a file of text. */
export async function exportSelectionToFile(options: {
  format: 'html' | 'markdown' | 'txt'
  scope?: 'selection' | 'document'
  outputPath?: string
}) {
  const context = getActiveEditorContext()
  if (!context) {
    await openAlertModal({
      title: t('Export failed'),
      message: t('Open a document first.')
    })
    return null
  }

  const { state } = context.activeEntry.editor
  const isSelection = options.scope !== 'document'
  if (isSelection && state.selection.empty) {
    await openAlertModal({
      title: t('Only the selection'),
      message: t('Select something in the document first.')
    })
    return null
  }

  let content = ''
  const extension = options.format === 'markdown' ? 'md' : options.format
  if (options.format === 'txt') {
    const { from, to } = isSelection ? state.selection : { from: 0, to: state.doc.content.size }
    const doc = state.schema.nodeFromJSON(forReaders(state.doc.cut(from, to).toJSON()))
    content = doc.textBetween(0, doc.content.size, '\n', (node) =>
      node.type.name === 'hardBreak' ? '\n' : (node.type.spec.toText?.({ node }) ?? ' ')
    )
  } else {
    const html = buildActiveEditorHtml(context, isSelection)
    content = options.format === 'html' ? html : htmlToMarkdown(html)
  }

  const suggestedName = `${context.activeDocument?.document?.name || 'selection'}.${extension}`
  const outputPath =
    options.outputPath ||
    (await askWhereToExport({
      title: 'Export selection',
      defaultPath: suggestedName,
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }]
    }))
  if (!outputPath) return null
  await writeExport(outputPath, content)

  if (context.activeDocument) {
    recordDocumentExport(context.activeDocument, {
      format: extension,
      target:
        options.format === 'html'
          ? 'selection-html'
          : options.format === 'txt'
            ? 'selection-text'
            : 'selection-markdown',
      outputPath,
      selectionOnly: isSelection,
      scope: isSelection ? 'selection' : 'document'
    })
  }
  announceFile(outputPath)
  return outputPath
}

export async function exportTablesToFile(options: {
  format: 'csv' | 'markdown' | 'html'
  scope?: TableExportScope
  outputPath?: string
}) {
  const context = getActiveEditorContext()
  if (!context) {
    await openAlertModal({ title: 'Export failed', message: 'No active editor available.' })
    return null
  }

  const scope = options.scope || 'all'
  const html = buildActiveEditorHtml(context, scope === 'selected')
  const tables = extractTables(html)
  if (!tables.length) {
    await openAlertModal({ title: 'Export tables', message: 'No tables found to export.' })
    return null
  }

  let content = ''
  let extension = options.format === 'markdown' ? 'md' : options.format
  if (options.format === 'html') {
    content = `<html><body>${tables.map((t) => t.outerHTML).join('\n')}</body></html>`
  } else if (options.format === 'markdown') {
    content = tables
      .map((t) => tableToMarkdown(t))
      .filter(Boolean)
      .join('\n\n')
  } else {
    // Excel takes a file without this mark for an old one, and breaks its accents.
    content = `\uFEFF${tables
      .map((t) => tableToCsv(t))
      .filter(Boolean)
      .join('\n\n')}`
  }

  const suggestedName = `${context.activeDocument?.document?.name || 'tables'}.${extension}`
  const outputPath =
    options.outputPath ||
    (await askWhereToExport({
      title: 'Export tables',
      defaultPath: suggestedName,
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }]
    }))
  if (!outputPath) return null
  await writeExport(outputPath, content)

  if (context.activeDocument) {
    recordDocumentExport(context.activeDocument, {
      format: extension,
      target:
        options.format === 'html'
          ? 'tables-html'
          : options.format === 'markdown'
            ? 'tables-markdown'
            : 'tables-csv',
      outputPath,
      scope: scope === 'selected' ? 'tables-selected' : 'tables-all'
    })
  }

  announceFile(outputPath)
  return outputPath
}
