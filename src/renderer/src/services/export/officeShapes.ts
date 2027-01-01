// The shapes the Word converter understands, where the editor writes others.

/** Word draws these bullets with its symbol fonts: elsewhere they are empty boxes. */
const SYMBOLS: Record<string, string> = {
  '\uf0b7': '•',
  '\uf06f': '○',
  '\uf0a7': '▪',
  '\uf06e': '■',
  '\uf071': '❑',
  '\uf0a8': '□',
  '\uf076': '❖',
  '\uf0d8': '➢',
  '\uf0e0': '→',
  '\uf0fc': '✓'
}

export const withReadableSymbols = (html: string): string =>
  html.replace(
    /[\uf06e\uf06f\uf071\uf076\uf0a7\uf0a8\uf0b7\uf0d8\uf0e0\uf0fc]/g,
    (symbol) => SYMBOLS[symbol]
  )

/**
 * The text of an item has to be in the item itself: in a paragraph of its own,
 * Word gets a bullet alone on its line, and the text on the next one.
 */
export function unwrapListItems(page: Document): void {
  page.querySelectorAll('li').forEach((item) => {
    // A task: its box is a control, which Word does not get.
    const box = item.querySelector(':scope > label input[type="checkbox"]')
    if (box) {
      const body = item.querySelector(':scope > div')
      const isDone = item.getAttribute('data-checked') === 'true' || box.hasAttribute('checked')
      item.replaceChildren(...(body ? Array.from(body.childNodes) : []))
      const text = item.querySelector(':scope > p') || item
      text.prepend(isDone ? '☑ ' : '☐ ')
    }
    const first = item.firstElementChild
    if (first?.tagName !== 'P' || item.firstChild !== first) return
    const look = [item.getAttribute('style'), first.getAttribute('style')].filter(Boolean)
    if (look.length) item.setAttribute('style', look.join(';'))
    first.replaceWith(...Array.from(first.childNodes))
  })
}

/**
 * The converter knows a line of a table by its width, its style and its color,
 * each on its own: "1px solid" is no line for it, and neither is `border="1"`.
 */
export function drawTableLines(page: Document): void {
  page.querySelectorAll<HTMLElement>('td, th').forEach((cell) => {
    const hasLines = Number(cell.closest('table')?.getAttribute('border')) > 0
    const { style } = cell
    const look: string[] = []
    for (const name of Array.from(style)) {
      if (!name.startsWith('border-')) look.push(`${name}:${style.getPropertyValue(name)}`)
    }
    for (const side of ['top', 'left', 'bottom', 'right']) {
      const part = (name: string): string => style.getPropertyValue(`border-${side}-${name}`)
      const kind = part('style') || (hasLines ? 'solid' : '')
      if (!kind) continue
      const width = kind === 'none' ? '0' : part('width') || '1px'
      const color = part('color')
      look.push(
        `border-${side}-width:${width}`,
        `border-${side}-style:${kind}`,
        `border-${side}-color:${/^(rgb|#)/.test(color) ? color : '#000000'}`
      )
    }
    // As text: a style writes its lines the short way again.
    if (look.length) cell.setAttribute('style', look.join(';'))
  })
}

/** What fits between the margins of the page Word gets, in pixels. */
const PAGE_WIDTH = 620

/** The converter reads the size of a picture in its style only. */
export function sizePictures(page: Document): void {
  page.querySelectorAll('img').forEach((image) => {
    const size = (name: 'width' | 'height'): number => {
      const value = image.style[name] || image.getAttribute(name) || ''
      return /^[\d.]+(px)?$/.test(value) ? parseFloat(value) : 0
    }
    const width = size('width')
    const height = size('height')
    if (!width) return
    const scale = Math.min(1, PAGE_WIDTH / width)
    image.style.width = `${Math.round(width * scale)}px`
    if (height) image.style.height = `${Math.round(height * scale)}px`
  })
}

/** The converter takes one font, and leaves out a list of them. */
export function firstFonts(page: Document): void {
  page.querySelectorAll<HTMLElement>('[style*="font-family"]').forEach((element) => {
    const [first, ...others] = element.style.fontFamily.split(',')
    if (others.length && first.trim()) element.style.fontFamily = first.trim()
  })
}

/** The converter describes a picture by its address: all of its data, in a screen reader. */
export async function withoutAddressesAsDescriptions(docx: Uint8Array): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(docx)
  const name = 'word/document.xml'
  const body = (await zip.file(name)?.async('string')) ?? ''
  const clean = body.replace(/ descr="(?:data|blob|ddoc|file):[^"]*"/g, '')
  if (clean === body) return docx
  zip.file(name, clean)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
