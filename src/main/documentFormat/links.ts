/**
 * Links to the document's own files.
 *
 * The editor writes them with the full path of the working copy, which breaks
 * them on another computer and tells the name of the user. In the file, a link
 * to an item has its ID, and opening the document puts the new path back:
 *
 *   item:n_12         the path as it is
 *   item:~n_12        written with encodeURI
 *   item:%n_12        written with encodeURIComponent
 *   item:=n_12        the characters "item:n_12"
 *
 * What is not an item (a folder, a file that is gone) keeps its path, and only
 * the folder of the document is replaced:
 *
 *   ddoc-root:/     the path as it is         ddoc-root:.     the folder itself
 *   ddoc-root:~/    written with encodeURI    ddoc-root:=     the word "ddoc-root:"
 *   ddoc-root:%2F   written with encodeURIComponent
 *
 * The Go implementation of the server does the same.
 */
import { ID_PATTERN } from './format'

const MARK = 'ddoc-root:'
const ITEM = 'item:'

export type TextKind = 'html' | 'json'

/**
 * The text of a part whose links can be converted, or null. Some `.json` files
 * of sheets hold binary data, which a path of another length would damage.
 */
export function convertibleText(data: Buffer, kind: TextKind): string | null {
  const text = data.toString('utf-8')
  if (!Buffer.from(text, 'utf-8').equals(data)) return null
  return kind === 'html' || /^\s*[[{"]/.test(text) ? text : null
}

/** How `root` is written inside a file of this kind. */
function writtenAs(root: string, kind: TextKind): string {
  if (kind === 'json') return JSON.stringify(root).slice(1, -1)
  return root.replace(/&/g, '&amp;')
}

const isWordCharacter = (character: string): boolean => /[\w.%-]/.test(character)

/** Replaces `needle`, except in the middle of a longer path. */
function replacePath(text: string, needle: string, mark: string): string {
  let from = text.indexOf(needle)
  if (from < 0) return text
  let result = ''
  let copied = 0
  while (from >= 0) {
    if (from === 0 || !isWordCharacter(text[from - 1])) {
      result += text.slice(copied, from) + mark
      copied = from + needle.length
    }
    from = text.indexOf(needle, from + needle.length)
  }
  return result + text.slice(copied)
}

const LITERAL_ITEM = new RegExp(`item:(=*)([~%]?)(${ID_PATTERN})`, 'g')
/** A text may have "item:" just before a path: that is not a link to an item. */
const ANY_MARK = new RegExp(
  `(item:[=~%\\w-]*)?ddoc-root:(=|/|\\.|~/|%2F)|item:(=*)([~%]?)(${ID_PATTERN})`,
  'g'
)

type Written = { ids: Map<string, string>; lengths: number[] }

/** The items of a document, for links to them and back. */
export class ItemLinks {
  private readonly written = new Map<string, Written>()

  constructor(readonly pathById: ReadonlyMap<string, string>) {}

  has(id: string): boolean {
    return this.pathById.has(id)
  }

  /** Every path as it is written after a mark of this style. */
  private paths(style: string, kind: TextKind): Written {
    const key = style === '/' ? kind : style
    let known = this.written.get(key)
    if (!known) {
      const write = (value: string): string => {
        if (style === '/') return writtenAs(value, kind)
        return style === '~/' ? encodeURI(value) : encodeURIComponent(value)
      }
      const ids = new Map([...this.pathById].map(([id, itemPath]) => [write(itemPath), id]))
      const lengths = [...new Set([...ids.keys()].map((value) => value.length))]
      known = { ids, lengths: lengths.sort((a, b) => b - a) }
      this.written.set(key, known)
    }
    return known
  }

  /** The item whose path is at `from`: the longest one, "a.png.html" before "a.png". */
  find(
    text: string,
    from: number,
    style: string,
    kind: TextKind
  ): { id: string; end: number } | null {
    const { ids, lengths } = this.paths(style, kind)
    for (const length of lengths) {
      const end = from + length
      if (end > text.length || (end < text.length && /[\w./%-]/.test(text[end]))) continue
      const id = ids.get(text.slice(from, end))
      if (id) return { id, end }
    }
    return null
  }
}

const STYLES: [mark: string, item: string][] = [
  ['/', ''],
  ['~/', '~'],
  ['%2F', '%']
]

/** `ddoc-root:/assets/a.png` becomes `item:n_12` when there is such an item. */
function linkItems(text: string, links: ItemLinks, isPlainRoot: boolean, kind: TextKind): string {
  let at = text.indexOf(MARK)
  if (at < 0) return text
  let result = ''
  let copied = 0
  for (; at >= 0; at = text.indexOf(MARK, at + MARK.length)) {
    const from = at + MARK.length
    const style = STYLES.find(([mark]) => text.startsWith(mark, from))
    // "item:" just before would be read as the start of the link.
    if (!style || text.slice(at - ITEM.length, at) === ITEM) continue
    const [mark] = style
    let [, prefix] = style
    let found = links.find(text, from + mark.length, mark, kind)
    if (!found && mark === '/' && isPlainRoot) {
      // Nothing to encode in the folder, so only the rest shows the style.
      prefix = '~'
      found = links.find(text, from + mark.length, '~/', kind)
    }
    if (!found) continue
    result += text.slice(copied, at) + ITEM + prefix + found.id
    copied = found.end
  }
  return result + text.slice(copied)
}

export function toPortableLinks(
  text: string,
  root: string,
  kind: TextKind,
  links: ItemLinks
): string {
  let result = text.split(MARK).join(`${MARK}=`)
  result = result.replace(LITERAL_ITEM, (match, marks: string, style: string, id: string) =>
    links.has(id) ? `${ITEM}=${marks}${style}${id}` : match
  )
  const clean = root.replace(/[\\/]+$/, '')
  // A short root would match unrelated text.
  if (clean.length < 4) return result
  const plain = writtenAs(clean, kind)
  const encoded = encodeURI(clean)
  result = replacePath(result, `${encodeURIComponent(clean)}%2F`, `${MARK}%2F`)
  result = replacePath(result, `${plain}/`, `${MARK}/`)
  result = replacePath(result, `${plain}"`, `${MARK}."`)
  if (encoded !== clean) result = replacePath(result, `${encoded}/`, `${MARK}~/`)
  if (clean.includes('\\')) {
    // Windows. The rest of the path uses "/" in the file, on every system.
    const separator = kind === 'json' ? '\\\\' : '\\'
    result = replacePath(result, `${plain}${separator}`, `${MARK}\u0000`)
    result = result.replace(
      // eslint-disable-next-line no-control-regex -- the mark set just above
      /ddoc-root:\u0000([^"'<>\n]*)/g,
      (_match, rest: string) => `${MARK}/${rest.replace(/\\+/g, '/')}`
    )
    const encodedRoot = `${encodeURIComponent(clean)}%5C`
    result = replacePath(result, encodedRoot, `${MARK}\u0000`)
    result = result.replace(
      // eslint-disable-next-line no-control-regex -- the mark set just above
      /ddoc-root:\u0000([^"'<>\n]*)/g,
      (_match, rest: string) => `${MARK}%2F${rest.replace(/%5C/gi, '%2F')}`
    )
  }
  return linkItems(result, links, encoded === clean, kind)
}

export function fromPortableLinks(
  text: string,
  root: string,
  kind: TextKind,
  links: ItemLinks
): string {
  if (!text.includes(MARK) && !text.includes(ITEM)) return text
  const clean = root.replace(/[\\/]+$/, '')
  const plain = writtenAs(clean, kind)
  return text.replace(ANY_MARK, (match, before = '', mark, escaped, style, id) => {
    if (mark === '=') return before + MARK
    if (mark === '/') return `${before}${plain}/`
    if (mark === '.') return before + plain
    if (mark === '~/') return `${before}${encodeURI(clean)}/`
    if (mark === '%2F') return `${before}${encodeURIComponent(clean)}%2F`
    const itemPath = links.pathById.get(id)
    if (itemPath === undefined) return match
    if (escaped) return ITEM + escaped.slice(1) + style + id
    if (style === '~') return `${encodeURI(clean)}/${encodeURI(itemPath)}`
    if (style === '%') return `${encodeURIComponent(clean)}%2F${encodeURIComponent(itemPath)}`
    return `${plain}/${writtenAs(itemPath, kind)}`
  })
}
