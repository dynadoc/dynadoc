import { convertDocumentMultipart } from './rpc'
import { webNode } from './node'
import Utils from '../../../utils/Utils'
import { CustomFileExtensionProps } from '../../../extensions/tiptap/CustomFileFolderExtension/utils/common.utils'

type ConvertedFile = { path: string; data: string }
type Conversion = { file: Blob; fileName: string; kind: string; outputPath: string }

const PIXELS_PER_UNIT: Record<string, number> = { in: 96, pt: 96 / 72, cm: 96 / 2.54, px: 1 }

const toBytes = (base64: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))

function toPixels(length: string): string {
  const [, value, unit] = /^([\d.]+)(in|pt|cm|px)$/.exec(length.trim()) || []
  return value ? String(Math.round(Number(value) * PIXELS_PER_UNIT[unit])) : ''
}

/**
 * An image of the document is a `<file>` naming it on the drive, as when it is
 * added by hand: the browser cannot load a drive path from an `<img>`.
 */
function useDriveImages(html: string, folder: string, paths: Set<string>): string {
  const page = new DOMParser().parseFromString(html, 'text/html')
  page.querySelectorAll('img[src]').forEach((image) => {
    const source = image.getAttribute('src') || ''
    if (!paths.has(source)) return
    const file = page.createElement(CustomFileExtensionProps.tagName)
    file.setAttribute(CustomFileExtensionProps.attributeSrc, webNode.path.join(folder, source))
    const { width, height } = (image as HTMLElement).style
    if (toPixels(width)) file.setAttribute('width', toPixels(width))
    if (toPixels(height)) file.setAttribute('height', toPixels(height))
    image.replaceWith(file)
  })
  return `<!DOCTYPE html>\n${page.documentElement.outerHTML}`
}

/** Converts to a page and its images, written in `outputPath`, a folder. */
export async function convertIntoFolder(conversion: Conversion): Promise<string> {
  const { data, files } = await convertDocumentMultipart<string, ConvertedFile>(conversion)
  // An older server keeps the files in a folder of its own, which the document
  // would not find: better to say so than to open an empty one.
  if (!files) throw new Error('This server has to be updated to import this type of file.')

  const folder = conversion.outputPath
  const paths = new Set(files.map((file) => file.path))
  // The page last: without it, a folder is not a document.
  for (const file of files.filter(({ path }) => path !== data)) {
    const target = webNode.path.join(folder, file.path)
    await webNode.fsPromises.mkdir(webNode.path.dirname(target), { recursive: true })
    await webNode.fsPromises.writeFile(target, toBytes(file.data))
  }
  const page = files.find(({ path }) => path === data)
  if (!page) throw new Error('The converted page is missing.')
  const main = webNode.path.join(folder, Utils.MAIN_DOCUMENT_FILE)
  const html = new TextDecoder().decode(toBytes(page.data))
  await webNode.fsPromises.writeFile(main, useDriveImages(html, folder, paths), 'utf-8')
  return main
}

/** Converts to one file, answered as an address the browser can download. */
export async function convertToDownload(conversion: Conversion): Promise<string> {
  const { data, files } = await convertDocumentMultipart<string, ConvertedFile>(conversion)
  const file = files?.find(({ path }) => path === data)
  // An older server answers the path of a public copy.
  if (!file) return data
  return URL.createObjectURL(new Blob([toBytes(file.data)]))
}
