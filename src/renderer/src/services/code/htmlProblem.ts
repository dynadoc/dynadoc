// Finds what is not finished in a piece of HTML.
//
// A browser repairs anything: with "<b>" typed and "</b>" still to come, it
// makes the rest of the document bold. The code of a document is therefore
// used only when every tag is complete.

export type HtmlProblem = {
  /** Where it is in the text, and how long. */
  offset: number
  length: number
  kind: 'unclosed' | 'unopened' | 'unfinished' | 'comment'
  tag: string
}

const VOID = new Set(
  'area base br col embed hr img input link meta param source track wbr'.split(' ')
)
const RAW = new Set(['style', 'script', 'textarea', 'title'])
const NAME = /[a-zA-Z][^\s/>]*/y

export function findHtmlProblem(html: string): HtmlProblem | null {
  const open: { tag: string; offset: number; length: number }[] = []
  let at = 0
  while ((at = html.indexOf('<', at)) >= 0) {
    if (html.startsWith('<!--', at)) {
      const end = html.indexOf('-->', at + 4)
      if (end < 0) return { offset: at, length: 4, kind: 'comment', tag: '<!--' }
      at = end + 3
      continue
    }
    const closing = html[at + 1] === '/'
    NAME.lastIndex = at + (closing ? 2 : 1)
    const name = NAME.exec(html)?.[0]
    if (!name) {
      // "a < b" is text; "</" and a "<" at the end are a tag being typed.
      if (closing || at === html.length - 1) {
        return { offset: at, length: closing ? 2 : 1, kind: 'unfinished', tag: '' }
      }
      at++
      continue
    }
    const tag = name.toLowerCase()
    let end = NAME.lastIndex
    let quote = ''
    for (; end < html.length; end++) {
      const char = html[end]
      if (quote) {
        if (char === quote) quote = ''
      } else if (char === '"' || char === "'") {
        // A quote counts only where a value starts: in <p title=it's> it does not.
        if (/=\s*$/.test(html.slice(Math.max(at, end - 20), end))) quote = char
      } else if (char === '>') break
      else if (char === '<') {
        return { offset: at, length: end - at, kind: 'unfinished', tag }
      }
    }
    const length = name.length + (closing ? 2 : 1)
    if (end >= html.length) return { offset: at, length, kind: 'unfinished', tag }

    if (closing) {
      const last = open.pop()
      if (!last) return { offset: at, length: end + 1 - at, kind: 'unopened', tag }
      if (last.tag !== tag) {
        return open.some((entry) => entry.tag === tag)
          ? { offset: last.offset, length: last.length, kind: 'unclosed', tag: last.tag }
          : { offset: at, length: end + 1 - at, kind: 'unopened', tag }
      }
    } else if (!VOID.has(tag)) {
      if (RAW.has(tag)) {
        const close = new RegExp(`</${tag}\\s*>`, 'ig')
        close.lastIndex = end + 1
        const match = close.exec(html)
        if (!match) return { offset: at, length, kind: 'unclosed', tag }
        at = match.index + match[0].length
        continue
      }
      open.push({ tag, offset: at, length })
    }
    at = end + 1
  }
  const last = open.pop()
  return last ? { ...last, kind: 'unclosed' } : null
}
