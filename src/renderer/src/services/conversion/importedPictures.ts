import { CustomFileExtensionProps } from '../../extensions/tiptap/CustomFileFolderExtension/utils/common.utils'
import { nodeApi } from '../../utils/shims/node'

const PIXELS_PER_UNIT: Record<string, number> = { in: 96, pt: 96 / 72, cm: 96 / 2.54, px: 1 }

function toPixels(length: string): string {
  const [, value, unit] = /^([\d.]+)(in|pt|cm|px)$/.exec(length.trim()) || []
  return value ? String(Math.round(Number(value) * PIXELS_PER_UNIT[unit])) : ''
}

/** The converter of the desktop names a picture by its whole path, others by where it is from the page. */
const pathOf = (source: string, folder: string): string =>
  nodeApi.path.normalize(
    nodeApi.path.isAbsolute(source) ? source : nodeApi.path.join(folder, source)
  )

/**
 * An image of the document is a `<file>` naming it on the disk or the drive, as
 * when it is added by hand: an `<img>` cannot load such a path.
 */
export function picturesAsFiles(html: string, folder: string, paths: Set<string>): string {
  const page = new DOMParser().parseFromString(html, 'text/html')
  page.querySelectorAll('img[src]').forEach((image) => {
    const source = image.getAttribute('src') || ''
    if (!paths.has(source)) return
    const file = page.createElement(CustomFileExtensionProps.tagName)
    file.setAttribute(CustomFileExtensionProps.attributeSrc, pathOf(source, folder))
    const { width, height } = (image as HTMLElement).style
    if (toPixels(width)) file.setAttribute('width', toPixels(width))
    if (toPixels(height)) file.setAttribute('height', toPixels(height))
    image.replaceWith(file)
  })
  return `<!DOCTYPE html>\n${page.documentElement.outerHTML}`
}

/** The pictures beside a converted page, by their address in it. */
export async function picturesBeside(html: string, folder: string): Promise<Set<string>> {
  const page = new DOMParser().parseFromString(html, 'text/html')
  const sources = Array.from(
    page.querySelectorAll('img[src]'),
    (image) => image.getAttribute('src') || ''
  )
  const found = new Set<string>()
  for (const source of new Set(sources)) {
    if (!source || /^[a-z]{2,}:/i.test(source)) continue
    const path = pathOf(source, folder)
    // A page can name any file of the computer: only its own pictures count.
    if (!path.startsWith(nodeApi.path.join(folder, '/'))) continue
    if (await nodeApi.fsPromises.exists(path)) found.add(source)
  }
  return found
}
