import { writeTableLooks } from './tableLooks'
import { edgeDistance } from '../../extensions/tiptap/CustomPaginationExtension/edgeDrawing'
import { bandOf } from '../../extensions/tiptap/CustomPaginationExtension/HeadersFootersExtension'
import Utils from '../../utils/Utils'
import { generateHTML } from '@tiptap/html'
import { _ } from 'svelte-i18n'
import { get } from 'svelte/store'
import type { Editor } from '@tiptap/core'
import { withPlainNumbers } from '../../extensions/tiptap/CustomListStyleExtension/listNumbering'
import { _$_documentEditorsList, _$_wysiwygEditorsList } from '../../stores/editor.store'
import { openAlertModal } from '../../stores/alertModal.store'
import { openConfirmModal } from '../../stores/confirmModal.store'
import EditorExtensionHelpers from '../../utils/EditorExtensionHelpers'
import {
  defaultPaginationOptions,
  getPaginationImpactedExtensionOptions,
  type PaginationPlusOptions
} from '../../extensions/tiptap/utils/common.utils'
import EditorCommonUtils from '../../utils/common.utils'
import {
  convertHtmlFileToDocx,
  convertHtmlFileToOdt,
  convertHtmlFileToOdp,
  ensureDocxExtension,
  ensureOdtExtension,
  ensureOdpExtension,
  maybeDownloadConvertedFile,
  toCompleteOfficeHtml,
  writeFileEnsuringDirAsync
} from '../conversion/officeConversion.service'
import { recordDocumentExport } from './exportTracking.service'
import { nodeApi } from '../../utils/shims/node'
import Platform from '../../libs/platform'
import { showExportToast } from './export.common.utils'
import { CustomVarExtensionProps } from '../../extensions/tiptap/CustomVarExtension/utils/common.utils'
import { CustomFileExtensionProps } from '../../extensions/tiptap/CustomFileFolderExtension/utils/common.utils'
import { toLocalPath } from '../../utils/assetUrl'
import { staticVariableText } from '../../extensions/tiptap/CustomVarExtension/utils/variableDisplay.utils'

const $_ = get(_)

type ActiveEditorContext = {
  activeEntry: ReturnType<typeof _$_wysiwygEditorsList.getActiveEntry>
  activeDocument: ReturnType<typeof _$_documentEditorsList.getActiveSync>
}

export type OfficeExportOptions = {
  format?: typeof Utils.OFFICE_EXTENSIONS_FORMAT.word | 'odt' | 'odp'
  outputPath?: string | null
  selectionOnly?: boolean
  promptSelection?: boolean
  includeComments?: boolean
  includeTrackChanges?: boolean
  watermarkText?: string
  openAfterExport?: boolean
  revealAfterExport?: boolean
  suggestedName?: string
  reasonLabel?: string
}

export type DocxExportOptions = OfficeExportOptions

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const LAST_DIR_KEY = 'ui:lastOfficeExportDir'
const TOAST_STYLE_ID = 'dynadoc-office-export-toast'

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
  return [
    ...EditorExtensionHelpers.getMainWysiwygExtensions(
      null,
      null,
      null,
      paginationOptions,
      impactedOptions,
      null
    )
  ]
}

function buildActiveEditorHtml(context: ActiveEditorContext, selectionOnly = false) {
  const editor = context.activeEntry.editor as Editor
  const editorExtensions = buildExtensions(context)
  if (selectionOnly) {
    const { from, to, empty } = editor.state.selection
    if (!empty) {
      const slice = editor.state.doc.slice(from, to)
      const selectionDoc = {
        type: 'doc',
        content: slice.content.toJSON()
      }
      return generateHTML(selectionDoc as any, editorExtensions)
    }
  }
  // The converter counts lists itself: each one tells it where to start.
  const json = withPlainNumbers(editor.state.doc).toJSON()
  const doc = new DOMParser().parseFromString(generateHTML(json, editorExtensions), 'text/html')
  writeTableLooks(doc, editor.view.dom)
  // The number of a page is known on the screen only.
  const shown = [...editor.view.dom.querySelectorAll('[data-page-field]')].filter(
    (field) => !field.closest('[data-rm-pagination], .rm-first-page-header')
  )
  doc.querySelectorAll('[data-page-field]').forEach((field, i) => {
    field.textContent = shown[i]?.textContent ?? ''
  })
  return doc.body.innerHTML
}

/** Word gets its headers, footers and page numbers. Without them the export is still good. */
async function addHeadersFooters(filePath: string, context: ActiveEditorContext): Promise<string> {
  const { storage } = context.activeEntry.editor as Editor
  const { numbers, pages } = storage.pageNumbers
  const { settings } = storage.headersFooters
  if (!filePath || (!numbers.looks.length && !Object.keys(settings.parts).length)) return filePath
  try {
    const { addHeadersFootersToDocx } = await import('./docxHeadersFooters')
    const box = storage.PaginationPlus as unknown as Parameters<typeof bandOf>[0]
    const distances = {
      header: edgeDistance(settings, 'header', bandOf(box, 'header')),
      footer: edgeDistance(settings, 'footer', bandOf(box, 'footer'))
    }
    const add = (file: ArrayBuffer): Promise<Uint8Array> =>
      addHeadersFootersToDocx(new Uint8Array(file), numbers, pages, { settings, distances })
    if (filePath.startsWith('blob:')) {
      const next = await add(await (await fetch(filePath)).arrayBuffer())
      URL.revokeObjectURL(filePath)
      return URL.createObjectURL(new Blob([next as BlobPart], { type: DOCX_TYPE }))
    }
    const file = await nodeApi.fsPromises.readFile(filePath)
    await nodeApi.fsPromises.writeFile(filePath, await add(file as ArrayBuffer))
  } catch (error) {
    console.warn('Word export: the headers, footers and page numbers were not added', error)
  }
  return filePath
}

function sanitizeHtmlForOffice(html: string, editorId: string): string {
  if (!html) return ''

  const parser = new DOMParser()
  const doc = parser.parseFromString(html, 'text/html')

  const blacklist = [
    'script',
    'iframe',
    'canvas',
    'video',
    'audio',
    'svg',
    'math',
    'source',
    'track',
    'embed'
  ]
  blacklist.forEach((tag) => {
    const elements = doc.querySelectorAll(tag)
    elements.forEach((el) => el.remove())
  })

  // A chip is saved as its `{name}`: the exported file shows its value.
  const nameAttribute = CustomVarExtensionProps.tagAttributeDataVariable
  doc.querySelectorAll(`[${nameAttribute}]`).forEach((chip) => {
    const text = staticVariableText(chip.getAttribute(nameAttribute) || '', editorId)
    chip.replaceChildren(
      ...text.split('\n').flatMap((line, i) => (i ? [doc.createElement('br'), line] : [line]))
    )
  })

  return doc.body.innerHTML
}

function buildOfficeCss(context: ActiveEditorContext): string {
  const chunks: string[] = []
  const root =
    context.activeEntry.editor?.view?.dom ||
    context.activeEntry.editorHTMLContainer ||
    context.activeEntry.editorHTMLElement
  if (root instanceof HTMLElement) {
    const style = window.getComputedStyle(root)
    chunks.push(
      `body{font-family:${style.fontFamily};font-size:${style.fontSize};line-height:${style.lineHeight};color:${style.color};}`
    )
  }

  document.querySelectorAll('style').forEach((styleEl) => {
    const text = styleEl.textContent?.trim()
    if (text) chunks.push(text)
  })

  return chunks.join('\n')
}

/**
 * The text's own look, for the page sent to the server: it cannot read a linked
 * file, and the styles of the application are not the document's. The colour is
 * left out, being the theme's.
 */
function buildTextCss(context: ActiveEditorContext): string {
  const root = context.activeEntry.editor?.view?.dom
  if (!(root instanceof HTMLElement)) return ''
  const { fontFamily, fontSize } = window.getComputedStyle(root)
  return `body{font-family:${fontFamily};font-size:${fontSize};}`
}

const IMAGE_MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.webp': 'image/webp'
}

/** Puts the images in the page: the converter does not see the user's files. */
async function embedImages(html: string): Promise<string> {
  const page = new DOMParser().parseFromString(html, 'text/html')
  const sources = page.querySelectorAll(`img[src], ${CustomFileExtensionProps.tagName}[src]`)
  await Promise.all(
    Array.from(sources, async (element) => {
      const path = toLocalPath(element.getAttribute('src') || '').split('?')[0]
      const type = IMAGE_MIME_TYPES[nodeApi.path.extname(path).toLowerCase()]
      if (!type || /^(data|blob|https?):/i.test(path)) return
      try {
        const bytes = (await nodeApi.fsPromises.readFile(path)) as unknown as Uint8Array
        const image = page.createElement('img')
        image.setAttribute('src', `data:${type};base64,${Buffer.from(bytes).toString('base64')}`)
        for (const name of ['alt', 'width', 'height']) {
          const value = element.getAttribute(name)
          if (value) image.setAttribute(name, value)
        }
        element.replaceWith(image)
      } catch (error) {
        console.warn('An image is missing from the export', { path, error })
      }
    })
  )
  return page.body.innerHTML
}

function getLastExportDir(): string | null {
  try {
    return window.localStorage.getItem(LAST_DIR_KEY)
  } catch {
    return null
  }
}

function setLastExportDir(dir: string) {
  try {
    window.localStorage.setItem(LAST_DIR_KEY, dir)
  } catch {
    // ignore storage failures
  }
}

/* function ensureToastStyles() {
  if (document.getElementById(TOAST_STYLE_ID)) return
  const style = document.createElement('style')
  style.id = TOAST_STYLE_ID
  style.textContent = `
    .office-export-toast {
      position: fixed;
      right: 20px;
      bottom: 24px;
      z-index: 10000;
      min-width: 320px;
      max-width: 420px;
      background: rgba(20, 20, 20, 0.95);
      color: #f3f4f6;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 14px;
      padding: 14px 16px;
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.35);
      backdrop-filter: blur(10px);
      opacity: 0;
      transform: translateY(12px);
      transition: opacity 160ms ease, transform 160ms ease;
      font-size: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .office-export-toast.show {
      opacity: 1;
      transform: translateY(0);
    }
    .office-export-toast .title {
      font-weight: 600;
      letter-spacing: 0.3px;
      font-size: 13px;
    }
    .office-export-toast .path {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
      font-size: 10px;
      color: rgba(255, 255, 255, 0.6);
      word-break: break-all;
      line-height: 1.3;
    }
    .office-export-toast .actions {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .office-export-toast .btn {
      border: none;
      border-radius: 999px;
      padding: 6px 12px;
      font-size: 11px;
      cursor: pointer;
      background: rgba(255, 255, 255, 0.08);
      color: #f8fafc;
      transition: background 120ms ease, transform 120ms ease;
    }
    .office-export-toast .btn.primary {
      background: rgba(59, 130, 246, 0.9);
      color: #fff;
    }
    .office-export-toast .btn:hover {
      background: rgba(255, 255, 255, 0.16);
      transform: translateY(-1px);
    }
    .office-export-toast .btn.primary:hover {
      background: rgba(37, 99, 235, 0.9);
    }
  `
  document.head.appendChild(style)
}

export function showExportToast(payload: {
  title: string
  path: string
  onOpen: () => void
  onReveal: () => void
}) {
  ensureToastStyles()

  const toast = document.createElement('div')
  toast.className = 'office-export-toast'
  toast.innerHTML = `
    <div class="title">${payload.title}</div>
    <div class="path">${payload.path}</div>
    <div class="actions">
      <button class="btn primary" data-action="open">Open</button>
      <button class="btn" data-action="reveal">Show in Folder</button>
      <button class="btn" data-action="copy">Copy Path</button>
      <button class="btn" data-action="dismiss">Dismiss</button>
    </div>
  `

  const cleanup = () => {
    toast.classList.remove('show')
    setTimeout(() => toast.remove(), 160)
  }

  toast.addEventListener('click', async (event) => {
    const target = event.target as HTMLElement
    const action = target?.dataset?.action
    if (!action) return
    if (action === 'open') payload.onOpen()
    if (action === 'reveal') payload.onReveal()
    if (action === 'copy') {
      try {
        await EditorCommonUtils.copyToClipboard(payload.path)
      } catch {
        // ignore clipboard failures
      }
    }
    if (action === 'dismiss') cleanup()
  })

  document.body.appendChild(toast)
  requestAnimationFrame(() => toast.classList.add('show'))
  setTimeout(cleanup, 9000)
} */

export async function exportActiveEditorToDocx(options: OfficeExportOptions = {}) {
  return exportActiveEditorToOffice({ ...options, format: 'docx' })
}

export async function exportActiveEditorToOdt(options: OfficeExportOptions = {}) {
  return exportActiveEditorToOffice({ ...options, format: 'odt' })
}

export async function exportActiveEditorToOdp(options: OfficeExportOptions = {}) {
  return exportActiveEditorToOffice({ ...options, format: 'odp' })
}

export async function exportActiveEditorToOffice(options: OfficeExportOptions = {}) {
  const format = options.format || 'docx'
  const context = getActiveEditorContext()
  if (!context) {
    await openAlertModal({ title: 'Export failed', message: 'No active editor available.' })
    return null
  }
  try {
    EditorCommonUtils.toggleDocumentBodyLoading()

    const editor = context.activeEntry.editor as Editor
    let selectionOnly = !!options.selectionOnly

    if (!selectionOnly && options.promptSelection && !editor.state.selection.empty) {
      const choice = await openConfirmModal({
        title: 'Export selection only?',
        message: 'You have a selection in the editor. Do you want to export only the selection?'
      })
      selectionOnly = choice
    }

    if (selectionOnly && editor.state.selection.empty) {
      await openAlertModal({
        title: 'Export selection',
        message: 'Select content in the editor to export only a selection.'
      })
      return null
    }

    const htmlFragment = await embedImages(
      sanitizeHtmlForOffice(buildActiveEditorHtml(context, selectionOnly), context.activeEntry.id)
    )
    const docTitle = options.suggestedName || context.activeDocument?.document?.name || 'export'

    let outputPath = options.outputPath
    if (!outputPath && Platform.isDesktopPlatform) {
      const lastDir = getLastExportDir()
      const baseDir =
        lastDir ||
        context.activeDocument?.document?.dirPath ||
        nodeApi.path.dirname(context.activeEntry.filePath)
      const defaultPath = baseDir
        ? nodeApi.path.join(baseDir, `${docTitle}.${format}`)
        : `${docTitle}.${format}`

      const filters = {
        docx: [{ name: $_('Word Document'), extensions: ['docx'] }],
        odt: [{ name: $_('OpenDocument Text'), extensions: ['odt'] }],
        odp: [{ name: $_('OpenDocument Presentation'), extensions: ['odp'] }]
      }

      outputPath = await window.api.saveDialogFile({
        title: `Export to ${format.toUpperCase()}`,
        defaultPath,
        filters: filters[format]
      })
    }

    const extensionEnsurer = {
      docx: ensureDocxExtension,
      odt: ensureOdtExtension,
      odp: ensureOdpExtension
    }
    const finalOutputPath = outputPath
      ? extensionEnsurer[format](outputPath)
      : `${docTitle}.${format}`
    const tempFileName = `dynadoc-${format}-export-${Date.now()}`
    const cssFilePathName = `${tempFileName}-styles.css`

    // Staged in the application's temp folder, not next to the output: the
    // Save dialog grants the chosen file only, so writing a sibling .html and
    // .css there was refused, and the export failed before it began.
    const localStagingDir = Platform.isDesktopPlatform
      ? nodeApi.path.join((await window.api.getTempDir?.()) || '', 'export-staging')
      : ''
    const tempFilePath = nodeApi.path.join(localStagingDir, `${tempFileName}-${Date.now()}.html`)
    const cssFilePath = nodeApi.path.join(localStagingDir, cssFilePathName)

    const cssContent = Platform.isDesktopPlatform ? buildOfficeCss(context) : ''
    if (cssContent.trim()) {
      await writeFileEnsuringDirAsync(cssFilePath, cssContent, 'utf-8')
    }

    let fullHtml = toCompleteOfficeHtml(htmlFragment, {
      title: docTitle,
      styles: cssContent.trim() ? [cssFilePath] : [],
      css: Platform.isDesktopPlatform ? '' : buildTextCss(context)
    })

    // Force self-closing tags for common XHTML void elements
    fullHtml = fullHtml.replace(
      /<(link|meta|img|br|hr|input|source|track|col|base|param|embed|wbr)([^>]*)>/gi,
      (match, tag, attrs) => {
        if (attrs.trim().endsWith('/')) return match
        return `<${tag}${attrs}/>`
      }
    )

    await writeFileEnsuringDirAsync(tempFilePath, fullHtml, 'utf-8')

    let resultPath = ''
    try {
      const conversionOptions = {
        ensureCompleteHtml: false,
        downloadOnWeb: false
      }

      if (format === 'docx') {
        resultPath = await convertHtmlFileToDocx(tempFilePath, finalOutputPath, conversionOptions)
        if (!selectionOnly) resultPath = await addHeadersFooters(resultPath, context)
      } else if (format === 'odt') {
        resultPath = await convertHtmlFileToOdt(tempFilePath, finalOutputPath, conversionOptions)
      } else if (format === 'odp') {
        resultPath = await convertHtmlFileToOdp(tempFilePath, finalOutputPath, conversionOptions)
      }
    } catch (error) {
      console.error(`${format.toUpperCase()} export failed:`, error)
      await openAlertModal({
        title: 'Export failed',
        message: `Unable to export the document to ${format.toUpperCase()}. ${String(error)}`.slice(
          0,
          300
        )
      })
      return null
    } finally {
      try {
        await nodeApi.fsPromises.unlink(tempFilePath)
        if (cssContent.trim()) await nodeApi.fsPromises.unlink(cssFilePath)
      } catch {
        // ignore cleanup failure
      }
    }

    let resolvedPath = resultPath
    console.log(`[docx] Exported ${format.toUpperCase()} file path:`, {
      resultPath,
      resolvedPath,
      finalOutputPath,
      tempFilePath: tempFilePath
    })

    if (Platform.isDesktopPlatform && resolvedPath && resolvedPath !== finalOutputPath) {
      try {
        if (await nodeApi.fsPromises.exists(resolvedPath)) {
          await nodeApi.fsPromises.rename(resolvedPath, finalOutputPath)
          resolvedPath = finalOutputPath
        }
      } catch {
        // ignore move failure
      }
    }

    if (!resolvedPath) {
      await openAlertModal({
        title: 'Export failed',
        message: `${format.toUpperCase()} export did not produce a valid file.`
      })
      return null
    }

    if (Platform.isDesktopPlatform) {
      setLastExportDir(nodeApi.path.dirname(resolvedPath))
      const openFile = () => window.api.openFile(resolvedPath)
      const revealFile = () => window.api.openFile(nodeApi.path.dirname(resolvedPath))

      if (options.openAfterExport) openFile()
      else if (options.revealAfterExport) revealFile()

      showExportToast({
        id: TOAST_STYLE_ID,
        title: options.reasonLabel || `${format.toUpperCase()} export ready`,
        path: resolvedPath,
        onOpen: openFile,
        onReveal: revealFile
      })
    }

    if (context?.activeDocument) {
      recordDocumentExport(context.activeDocument, {
        format: format,
        target: format,
        outputPath: resolvedPath.startsWith('blob:') ? finalOutputPath : resolvedPath,
        selectionOnly,
        scope: selectionOnly ? 'selection' : 'document'
      })
    }

    await maybeDownloadConvertedFile(resolvedPath, nodeApi.path.basename(finalOutputPath))

    return resolvedPath
  } finally {
    EditorCommonUtils.toggleDocumentBodyLoading()
  }
}
