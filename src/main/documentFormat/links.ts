/**
 * Links to the document's own files.
 *
 * The editor writes them with the full path of the working copy, which breaks
 * them on another computer and tells the name of the user. In the file, that
 * path becomes a short mark; opening the document puts the new path back.
 *
 *   ddoc-root:/     the path as it is         ddoc-root:.     the folder itself
 *   ddoc-root:~/    written with encodeURI    ddoc-root:=     the word "ddoc-root:"
 *   ddoc-root:%2F   written with encodeURIComponent
 *
 * The Go implementation of the server does the same.
 */
const MARK = 'ddoc-root:'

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

export function toPortableLinks(text: string, root: string, kind: TextKind): string {
  let result = text.split(MARK).join(`${MARK}=`)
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
  return result
}

export function fromPortableLinks(text: string, root: string, kind: TextKind): string {
  if (!text.includes(MARK)) return text
  const clean = root.replace(/[\\/]+$/, '')
  const plain = writtenAs(clean, kind)
  return text.replace(/ddoc-root:(=|\/|\.|~\/|%2F)/g, (_match, mark: string) => {
    if (mark === '=') return MARK
    if (mark === '/') return `${plain}/`
    if (mark === '.') return plain
    if (mark === '~/') return `${encodeURI(clean)}/`
    return `${encodeURIComponent(clean)}%2F`
  })
}
