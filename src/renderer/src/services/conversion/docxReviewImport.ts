/**
 * The tracked changes of a Word file. The converter gives only the final text,
 * so each change leaves marks in the file, and comes back around its text.
 */
import type { ChangeInfo, ChangeKind } from '../../extensions/tiptap/CustomReviewExtension/changes'

interface WordChange extends ChangeInfo {
  kind: ChangeKind
  /** What the format was, where it differs. */
  before?: Record<string, string | null>
}

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const KINDS: Record<string, ChangeKind> = {
  ins: 'insert',
  moveTo: 'insert',
  del: 'delete',
  moveFrom: 'delete'
}
/** S and E are around a text, P is at the start of a paragraph whose break is new or deleted. */
const MARK = /DDOCREV(\d+)([SEP])/

const inW = (root: Document | Element, name: string): Element[] => [
  ...root.getElementsByTagNameNS(W, name)
]
const child = (element: Element | null | undefined, name: string): Element | undefined =>
  element ? [...element.children].find(({ localName }) => localName === name) : undefined
const valueOf = (element: Element | undefined, name = 'val'): string | null =>
  element?.getAttributeNS(W, name) ?? null

const isOn = (look: Element | undefined, name: string): boolean => {
  const element = child(look, name)
  return Boolean(element) && !['0', 'false', 'none'].includes(valueOf(element) ?? '')
}

/** The looks that can change, by the names of the text style. */
function looksOf(look: Element | undefined): Record<string, string | null> {
  const size = Number(valueOf(child(look, 'sz')))
  const color = valueOf(child(look, 'color'))
  const fill = valueOf(child(look, 'shd'), 'fill')
  const lines = [isOn(look, 'u') && 'underline', isOn(look, 'strike') && 'line-through']
  const lift = valueOf(child(look, 'vertAlign')) ?? ''
  return {
    fontWeight: isOn(look, 'b') ? 'bold' : null,
    fontStyle: isOn(look, 'i') ? 'italic' : null,
    textDecoration: lines.filter(Boolean).join(' ') || null,
    color: color && color !== 'auto' ? `#${color}` : null,
    backgroundColor:
      valueOf(child(look, 'highlight')) ?? (fill && fill !== 'auto' ? `#${fill}` : null),
    fontSize: size ? `${size / 2}pt` : null,
    fontFamily: valueOf(child(look, 'rFonts'), 'ascii'),
    verticalAlign: { superscript: 'super', subscript: 'sub' }[lift] ?? null
  }
}

/** Writes the marks into the text of Word. */
export function markWordChanges(page: Document): WordChange[] {
  const changes: WordChange[] = []
  const keep = (kind: ChangeKind, element: Element, before?: WordChange['before']): number =>
    changes.push({
      kind,
      id: crypto.randomUUID(),
      author: valueOf(element, 'author') ?? '',
      at: Date.parse(valueOf(element, 'date') ?? '') || Date.now(),
      ...(before ? { before } : {})
    }) - 1
  const mark = (index: number, sign: string, like?: Element): Element => {
    const run = page.createElementNS(W, 'w:r')
    const look = child(like, 'rPr')
    if (look) run.append(look.cloneNode(true))
    const text = page.createElementNS(W, 'w:t')
    text.textContent = `DDOCREV${index}${sign}`
    run.append(text)
    return run
  }

  for (const old of inW(page, 'rPrChange')) {
    const look = old.parentElement
    const run = look?.parentElement
    if (run?.localName === 'r') {
      const [was, is] = [looksOf(child(old, 'rPr')), looksOf(look ?? undefined)]
      const before = Object.fromEntries(Object.entries(was).filter(([name, at]) => is[name] !== at))
      if (Object.keys(before).length) {
        const index = keep('format', old, before)
        old.remove()
        run.before(mark(index, 'S', run))
        run.after(mark(index, 'E', run))
      }
    }
  }
  for (const name of Object.keys(KINDS)) {
    for (const element of inW(page, name)) {
      const parent = element.parentElement
      if (parent?.localName === 'rPr' && parent.parentElement?.localName === 'pPr') {
        // Word keeps it on the paragraph before the break, dynadoc on the one after.
        const next = parent.parentElement.parentElement?.nextElementSibling
        if (next?.localName !== 'p') continue
        const start = mark(keep(KINDS[name], element), 'P')
        const settings = child(next, 'pPr')
        if (settings) settings.after(start)
        else next.prepend(start)
        continue
      }
      const first = inW(element, 'r')[0]
      if (!first) continue
      const index = keep(KINDS[name], element)
      element.prepend(mark(index, 'S', first))
      element.append(mark(index, 'E', first))
    }
  }
  if (!changes.length) return changes
  for (const text of inW(page, 'delText')) {
    const shown = page.createElementNS(W, 'w:t')
    shown.setAttribute('xml:space', 'preserve')
    shown.textContent = text.textContent
    text.replaceWith(shown)
  }
  // The converter leaves out what is inside these.
  for (const name of ['del', 'moveFrom', 'ins', 'moveTo']) {
    for (const element of inW(page, name)) {
      if (inW(element, 'r').length) element.replaceWith(...element.childNodes)
    }
  }
  return changes
}

/** Takes the changes out of a Word file. Null when it has none. */
export async function takeWordChanges(
  file: Uint8Array
): Promise<{ file: Uint8Array; changes: WordChange[] } | null> {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(file)
  const source = await zip.file('word/document.xml')?.async('string')
  if (!source || !/<w:(ins|del|moveFrom|moveTo|rPrChange)\s/.test(source)) return null
  const page = new DOMParser().parseFromString(source, 'application/xml')
  if (page.getElementsByTagName('parsererror').length) return null
  const changes = markWordChanges(page)
  if (!changes.length) return null
  zip.file('word/document.xml', new XMLSerializer().serializeToString(page))
  return { file: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), changes }
}

/** The space between their children is not a text. */
const BETWEEN = new Set(['BODY', 'DIV', 'UL', 'OL', 'TABLE', 'TBODY', 'TR'])

/** Puts the changes around the converted text. */
export function putWordChanges(html: string, changes: WordChange[]): string {
  const page = new DOMParser().parseFromString(
    // Read as a text, the mark at the start of the file would be a first line.
    html.replace(/^\uFEFF/, ''),
    'text/html'
  )
  const open: WordChange[] = []

  const wrap = (node: ChildNode): void => {
    for (const { kind, id, author, at, before } of open) {
      const tag = { insert: 'ins', delete: 'del', format: 'span' }[kind]
      const element = page.createElement(tag)
      Object.assign(element.dataset, { change: kind, id, author, at: String(at) })
      if (before) element.dataset.before = JSON.stringify(before)
      node.replaceWith(element)
      element.append(node)
    }
  }

  const walker = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  const nodes: ChildNode[] = []
  while (walker.nextNode()) nodes.push(walker.currentNode as ChildNode)
  for (const node of nodes) {
    if (!(node instanceof Text)) {
      if (open.length && /^(img|br)$/i.test(node.nodeName)) wrap(node)
      continue
    }
    let rest = node
    for (let found = MARK.exec(rest.data); found; found = MARK.exec(rest.data)) {
      const sign = rest.splitText(found.index)
      if (rest.data && open.length) wrap(rest)
      rest = sign.splitText(found[0].length)
      const change = changes[Number(found[1])]
      if (change && found[2] === 'S') open.push(change)
      else if (change && found[2] === 'E') open.splice(open.indexOf(change), 1)
      else if (change) {
        const { kind, id, author, at } = change
        sign.parentElement
          ?.closest('p, h1, h2, h3, h4, h5, h6')
          ?.setAttribute('data-block-change', JSON.stringify({ kind, id, author, at }))
      }
      sign.remove()
    }
    if (rest.data && open.length && !BETWEEN.has(rest.parentElement?.tagName ?? '')) wrap(rest)
  }
  return `<!DOCTYPE html>\n${page.documentElement.outerHTML}`
}
