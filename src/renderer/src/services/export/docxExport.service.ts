import type { DocShape } from '../../extensions/tiptap/CustomShapeExtension/shape.types'
import { addShapesToDocx, markShapes } from './docxShapes'
import { addReviewToDocx, markReview, type ReviewNotes } from './docxReview'
import { writeTableLooks } from './tableLooks'
import {
  drawTableLines,
  firstFonts,
  sizePictures,
  unwrapListItems,
  withoutAddressesAsDescriptions
} from './officeShapes'
import { drawPictures, keepCodeLines } from './officeDrawings'
import { closeVoidTags } from './voidTags'
import { edgeDistance } from '../../extensions/tiptap/CustomPaginationExtension/edgeDrawing'
import { bandOf } from '../../extensions/tiptap/CustomPaginationExtension/HeadersFootersExtension'
import Utils from '../../utils/Utils'
import { generateHTML } from '@tiptap/html'
import { _ } from 'svelte-i18n'
import { get } from 'svelte/store'
import type { Editor, JSONContent } from '@tiptap/core'
import { readerContent } from '../../extensions/tiptap/coveredText/readerContent'
import { valueOfVariable } from '../../extensions/tiptap/CustomConditionExtension/conditionText'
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
  ensureDocxExtension,
  ensureOdtExtension,
  maybeDownloadConvertedFile,
  toCompleteOfficeHtml,
  writeFileEnsuringDirAsync
} from '../conversion/officeConversion.service'
import { askToUseServer, convertOffice } from '../conversion/officeServer'
import { recordDocumentExport } from './exportTracking.service'
import { nodeApi } from '../../utils/shims/node'
import Platform from '../../libs/platform'
import { showExportToast } from './export.common.utils'
import { CustomVarExtensionProps } from '../../extensions/tiptap/CustomVarExtension/utils/common.utils'
import { CustomFileExtensionProps } from '../../extensions/tiptap/CustomFileFolderExtension/utils/common.utils'
import { toLocalPath } from '../../utils/assetUrl'
import { addressOf, bytesAt, dropAddress } from '../../utils/fileAddress'
import { staticVariableText } from '../../extensions/tiptap/CustomVarExtension/utils/variableDisplay.utils'

/** In the language of the moment. */
const $_ = (key: string): string => get(_)(key)

type ActiveEditorContext = {
  /** Taken out of the text, for the Word file. */
  shapes?: DocShape[]
  /** The tracked changes and the comments, taken out too. */
  review?: ReviewNotes
  activeEntry: ReturnType<typeof _$_wysiwygEditorsList.getActiveEntry>
  activeDocument: ReturnType<typeof _$_documentEditorsList.getActiveSync>
}

export type OfficeExportOptions = {
  format?: typeof Utils.OFFICE_EXTENSIONS_FORMAT.word | 'odt'
  outputPath?: string | null
  selectionOnly?: boolean
  promptSelection?: boolean
  includeComments?: boolean
  includeTrackChanges?: boolean
  watermarkText?: string
  openAfterExport?: boolean
  revealAfterExport?: boolean
  suggestedName?: string
}

export type DocxExportOptions = OfficeExportOptions

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const LAST_DIR_KEY = 'ui:lastOfficeExportDir'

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

/** The document without what its readers do not get. */
const forReaders = (content: JSONContent): JSONContent =>
  readerContent(content, (name) => valueOfVariable(name)) ?? {
    type: 'doc',
    content: [{ type: 'paragraph' }]
  }

async function buildActiveEditorHtml(
  context: ActiveEditorContext,
  selectionOnly = false
): Promise<string> {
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
      const part = new DOMParser().parseFromString(
        generateHTML(forReaders(selectionDoc), editorExtensions),
        'text/html'
      )
      await drawPictures(part, editor.view, from, to)
      context.shapes = markShapes(part)
      context.review = markReview(part)
      return part.body.innerHTML
    }
  }
  // The converter counts lists itself: each one tells it where to start.
  const json = withPlainNumbers(editor.state.doc).toJSON()
  const doc = new DOMParser().parseFromString(
    generateHTML(forReaders(json), editorExtensions),
    'text/html'
  )
  writeTableLooks(doc, editor.view.dom)
  await drawPictures(doc, editor.view)
  context.shapes = markShapes(doc)
  context.review = markReview(doc)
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
async function withHeadersFooters(
  file: Uint8Array,
  context: ActiveEditorContext
): Promise<Uint8Array> {
  const { storage } = context.activeEntry.editor as Editor
  const { numbers, pages } = storage.pageNumbers
  const { settings } = storage.headersFooters
  if (!numbers.looks.length && !Object.keys(settings.parts).length) return file
  const { addHeadersFootersToDocx } = await import('./docxHeadersFooters')
  const box = storage.PaginationPlus as unknown as Parameters<typeof bandOf>[0]
  const distances = {
    header: edgeDistance(settings, 'header', bandOf(box, 'header')),
    footer: edgeDistance(settings, 'footer', bandOf(box, 'footer'))
  }
  return addHeadersFootersToDocx(file, numbers, pages, { settings, distances })
}

/** Adds what the converter leaves out. On the web, the file is an address. */
async function finishDocx(
  filePath: string,
  context: ActiveEditorContext,
  selectionOnly: boolean
): Promise<string> {
  if (!filePath) return filePath
  const isAddress = filePath.startsWith('blob:')
  try {
    const file = isAddress ? await bytesAt(filePath) : await nodeApi.fsPromises.readFile(filePath)
    const given = new Uint8Array(file as ArrayBuffer)
    let next = await withoutAddressesAsDescriptions(given)
    if (context.shapes?.length) next = await addShapesToDocx(next, context.shapes)
    if (context.review?.changes.length || context.review?.comments.length) {
      next = await addReviewToDocx(next, context.review)
    }
    if (!selectionOnly) next = await withHeadersFooters(next, context)
    if (next === given) return filePath
    if (isAddress) {
      dropAddress(filePath)
      return addressOf(new Blob([next as BlobPart], { type: DOCX_TYPE }))
    }
    await nodeApi.fsPromises.writeFile(filePath, next)
  } catch (error) {
    console.warn('Word export: what the converter leaves out was not added', error)
  }
  return filePath
}

/** Replaces a temporary Word file with its .odt: on the web, both are addresses. */
async function docxToOdt(docxPath: string, odtPath: string): Promise<string> {
  const isAddress = docxPath.startsWith('blob:')
  try {
    const docx = isAddress ? await bytesAt(docxPath) : await nodeApi.fsPromises.readFile(docxPath)
    const odt = await convertOffice('docx-to-odt', new Uint8Array(docx as ArrayBuffer))
    if (isAddress) return addressOf(new Blob([odt]))
    await nodeApi.fsPromises.writeFile(odtPath, odt)
    return odtPath
  } finally {
    if (isAddress) dropAddress(docxPath)
    else await nodeApi.fsPromises.unlink(docxPath).catch(() => undefined)
  }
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

  unwrapListItems(doc)
  keepCodeLines(doc)
  firstFonts(doc)
  drawTableLines(doc)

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
  sizePictures(page)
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

export async function exportActiveEditorToDocx(options: OfficeExportOptions = {}) {
  return exportActiveEditorToOffice({ ...options, format: 'docx' })
}

export async function exportActiveEditorToOdt(options: OfficeExportOptions = {}) {
  return exportActiveEditorToOffice({ ...options, format: 'odt' })
}

export async function exportActiveEditorToOffice(options: OfficeExportOptions = {}) {
  const format = options.format || 'docx'
  const context = getActiveEditorContext()
  if (!context) {
    await openAlertModal({ title: 'Export failed', message: 'No active editor available.' })
    return null
  }
  if (format === 'odt' && !(await askToUseServer())) return null
  try {
    EditorCommonUtils.toggleDocumentBodyLoading()

    const editor = context.activeEntry.editor as Editor
    let selectionOnly = !!options.selectionOnly

    if (!selectionOnly && options.promptSelection && !editor.state.selection.empty) {
      const choice = await openConfirmModal({
        title: $_('Export only the selection?'),
        message: $_('You have a selection in the document. What do you want to export?'),
        confirmText: $_('Only the selection'),
        cancelText: $_('The whole document')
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
      sanitizeHtmlForOffice(
        await buildActiveEditorHtml(context, selectionOnly),
        context.activeEntry.id
      )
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
        odt: [{ name: $_('OpenDocument Text'), extensions: ['odt'] }]
      }

      outputPath = await window.api.saveDialogFile({
        title: `Export to ${format.toUpperCase()}`,
        defaultPath,
        filters: filters[format]
      })
      if (!outputPath) return null
    }

    const extensionEnsurer = {
      docx: ensureDocxExtension,
      odt: ensureOdtExtension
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
    fullHtml = closeVoidTags(fullHtml)

    await writeFileEnsuringDirAsync(tempFilePath, fullHtml, 'utf-8')

    let resultPath = ''
    try {
      const conversionOptions = {
        ensureCompleteHtml: false,
        downloadOnWeb: false
      }

      // An .odt is made from the Word file, which has the headers and the footers.
      const docxPath =
        format === 'docx'
          ? finalOutputPath
          : nodeApi.path.join(localStagingDir, `${tempFileName}.docx`)
      resultPath = await convertHtmlFileToDocx(tempFilePath, docxPath, conversionOptions)
      resultPath = await finishDocx(resultPath, context, selectionOnly)
      if (format === 'odt' && resultPath) resultPath = await docxToOdt(resultPath, finalOutputPath)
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
        title: $_('The file is ready'),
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
