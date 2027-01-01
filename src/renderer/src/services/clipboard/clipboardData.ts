/**
 * What is in the clipboard, and its looks. No imports, so that the smoke tests
 * read it without the application.
 */

export interface ClipboardContent {
  text?: string
  html?: string
  /** Pictures, as files. */
  files?: File[]
}

/** How text is pasted, as in WPS and Word. */
export type PasteMode = 'source' | 'match' | 'text'

export const isPasteMode = (value: unknown): value is PasteMode =>
  value === 'source' || value === 'match' || value === 'text'

/** A paste like the one of the keyboard: everything that handles a paste handles it. */
export function pasteEventOf({ text, html, files = [] }: ClipboardContent): ClipboardEvent {
  const data = new DataTransfer()
  if (html) data.setData('text/html', html)
  if (text) data.setData('text/plain', text)
  for (const file of files) data.items.add(file)
  return new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
}

/** What a text keeps when it takes the look of the place it goes to. */
const KEPT_STYLES = [
  'font-weight',
  'font-style',
  'text-decoration',
  'text-decoration-line',
  'vertical-align',
  'list-style-type',
  'width',
  'height'
]

/**
 * The same text without its fonts, sizes and colors: it takes those of the place
 * it goes to. Bold, italic, links, lists and tables stay.
 */
export function withoutLooks(html: string): string {
  const page = new DOMParser().parseFromString(html, 'text/html')
  page.querySelectorAll('style, meta, link, script').forEach((element) => element.remove())
  page.querySelectorAll('font').forEach((font) => font.replaceWith(...font.childNodes))
  page.querySelectorAll<HTMLElement>('*').forEach((element) => {
    for (const name of ['class', 'color', 'face', 'bgcolor', 'align']) element.removeAttribute(name)
    if (!element.hasAttribute('style')) return
    const kept = KEPT_STYLES.map((name) => [name, element.style.getPropertyValue(name)])
      .filter(([, value]) => value)
      .map(([name, value]) => `${name}: ${value}`)
    if (kept.length) element.setAttribute('style', kept.join('; '))
    else element.removeAttribute('style')
  })
  return page.body.innerHTML
}

/** The looks of letters, which a paragraph or a style sheet gives to what is in it. */
const LETTER_STYLES = [
  'color',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-decoration-line'
]
const NO_LOOK = /^(inherit|initial|unset|currentcolor|windowtext|normal|none)$/i

/** The looks that the style sheets of a page give to its elements, as Word writes them. */
function looksOfSheets(page: Document): Map<Element, Map<string, string>> {
  const looks = new Map<Element, Map<string, string>>()
  for (const { textContent } of page.querySelectorAll('style')) {
    const sheet = new CSSStyleSheet()
    // Word puts `<!-- -->` around its styles, which CSS reads over.
    sheet.replaceSync(textContent ?? '')
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSStyleRule)) continue
      for (const name of LETTER_STYLES) {
        const value = rule.style.getPropertyValue(name)
        if (!value) continue
        for (const element of page.querySelectorAll(rule.selectorText)) {
          if (!looks.has(element)) looks.set(element, new Map())
          looks.get(element)!.set(name, value)
        }
      }
    }
  }
  return looks
}

/** What a tag says about its letters. */
const TAG_LOOKS: Record<string, [string, string]> = {
  b: ['font-weight', 'bold'],
  strong: ['font-weight', 'bold'],
  i: ['font-style', 'italic'],
  em: ['font-style', 'italic'],
  u: ['text-decoration-line', 'underline'],
  s: ['text-decoration-line', 'line-through']
}
const INLINE = 'span, font, b, strong, i, em, u, s, a, mark, sub, sup'

/**
 * The same page with the looks on the letters themselves. A document has them
 * there, and would lose the color or the size of a whole paragraph.
 */
export function withOwnLooks(html: string): string {
  const page = new DOMParser().parseFromString(html, 'text/html')
  const sheets = looksOfSheets(page)
  const walker = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  while (walker.nextNode()) texts.push(walker.currentNode as Text)
  for (const text of texts) {
    if (!text.data.trim() || text.parentElement?.closest('pre, code, style, script')) continue
    const looks = new Map<string, string>()
    const from = new Set<Element>()
    let isOfBlock = false
    for (let element = text.parentElement; element; element = element.parentElement) {
      const isInline = element.matches(INLINE)
      for (const name of LETTER_STYLES) {
        const value =
          element.style.getPropertyValue(name) ||
          sheets.get(element)?.get(name) ||
          (TAG_LOOKS[element.localName]?.[0] === name && TAG_LOOKS[element.localName][1])
        if (!value) continue
        const inner = looks.get(name)
        // A line under the letters and one through them are both shown.
        const isLine = name === 'text-decoration-line' && inner && !NO_LOOK.test(inner)
        if (inner && !isLine) continue
        if (isLine && (inner.includes(value) || NO_LOOK.test(value))) continue
        looks.set(name, isLine ? `${inner} ${value}` : value)
        from.add(element)
        isOfBlock ||= !isInline || !element.style.getPropertyValue(name)
      }
    }
    // The editor reads one part of a line by itself, but not one inside another.
    if (from.size < 2 && !isOfBlock) continue
    for (const [name, value] of looks) if (NO_LOOK.test(value)) looks.delete(name)
    if (!looks.size) continue
    const letters = page.createElement('span')
    for (const [name, value] of looks) letters.style.setProperty(name, value)
    text.replaceWith(letters)
    letters.append(text)
  }
  return page.documentElement.outerHTML
}

/**
 * A program that copies text gives a picture of it too. The picture is what was
 * copied only when there are no words, or when the page is that one picture.
 */
export function isPicture({ text, html, files }: ClipboardContent): boolean {
  if (!files?.length) return false
  if (text?.trim()) return false
  if (!html) return true
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  return !body.textContent?.trim() && body.querySelectorAll('img').length <= 1
}
