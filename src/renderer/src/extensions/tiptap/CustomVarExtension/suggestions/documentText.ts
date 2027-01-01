/**
 * The text of a saved document, block by block, for finding repeated values.
 *
 * Runs in a worker, where there is no DOMParser, and in
 * tests/smoke/variable-search.test.mjs: no import from the app.
 */
import { Parser } from 'htmlparser2'

export type TextBlock = {
  text: string
  /** Where the formatting changes: a value across one of these is not replaced. */
  breaks: number[]
}

/** Stands for a chip, a line break or any other element: no value crosses it. */
export const OBJECT_CHAR = '\uFFFC'

/** On a table that calculates. Its cells are read as text: a chip there is an empty cell. */
export const SHEET_TABLE = 'data-excel-table-sheet'

const tags = (names: string): Set<string> => new Set(names.split(' '))

const BLOCK_TAGS = tags(
  'html body main header footer nav aside address article section div p blockquote figure figcaption ' +
    'h1 h2 h3 h4 h5 h6 ul ol li dl dt dd table caption thead tbody tfoot tr td th details summary form'
)
const FORMAT_TAGS = tags(
  'span a b strong i em u s strike del ins sub sup mark small big font abbr cite q time label'
)
const EMPTY_TAGS = tags('meta link base col colgroup')

type OpenBlock = { text: string; breaks: number[]; style: string }
type OpenElement = { block?: OpenBlock; style?: boolean; skipped?: boolean }

/**
 * Every other element is skipped with what it holds: code, variable chips,
 * protected content, tables that calculate, and the app's own nodes (sheets,
 * slides, included files), whose text is not text of the document.
 */
export function extractTextBlocks(html: string): TextBlock[] {
  const blocks: TextBlock[] = []
  const elements: OpenElement[] = []
  const styles: string[] = []
  const root: OpenBlock = { text: '', breaks: [], style: '' }
  const open: OpenBlock[] = [root]
  let skipping = 0

  const flush = (block: OpenBlock): void => {
    // `{name}` in plain text becomes a chip when the document opens.
    const text = block.text
      .trimEnd()
      .replace(/\{[^{}]+\}/g, (reference) => OBJECT_CHAR.repeat(reference.length))
    if (/[^\s\uFFFC]/.test(text)) {
      blocks.push({ text, breaks: block.breaks.filter((at) => at > 0 && at < text.length) })
    }
    block.text = ''
    block.breaks = []
  }
  const append = (data: string): void => {
    const block = open[open.length - 1]
    let text = data.replace(/[ \t\r\n\f]+/g, ' ')
    // The editor keeps one space, and none at the start of a block.
    if (text.startsWith(' ') && (!block.text || block.text.endsWith(' '))) text = text.slice(1)
    if (!text) return
    const style = styles.join('')
    if (block.text && style !== block.style) block.breaks.push(block.text.length)
    block.style = style
    block.text += text
  }

  const parser = new Parser({
    onopentag(tag, attributes) {
      if (skipping) {
        skipping += 1
        elements.push({ skipped: true })
        return
      }
      if (BLOCK_TAGS.has(tag) && !attributes[SHEET_TABLE]) {
        flush(open[open.length - 1])
        const block = { text: '', breaks: [], style: '' }
        open.push(block)
        elements.push({ block })
        return
      }
      if (tag === 'review' && attributes.mode !== 'delete') {
        // A suggested insertion: a run of its own inside the paragraph.
        append(OBJECT_CHAR)
        const block = { text: '', breaks: [], style: '' }
        open.push(block)
        elements.push({ block })
        return
      }
      if (FORMAT_TAGS.has(tag) && !('data-variable' in attributes)) {
        // A span without attributes is no formatting for the editor.
        const plain = tag === 'span' && Object.keys(attributes).length === 0
        if (!plain) styles.push(`<${tag} ${JSON.stringify(attributes)}>`)
        elements.push({ style: !plain })
        return
      }
      if (!EMPTY_TAGS.has(tag)) append(OBJECT_CHAR)
      skipping = 1
      elements.push({ skipped: true })
    },
    ontext(data) {
      if (!skipping) append(data)
    },
    onclosetag() {
      const element = elements.pop()
      if (element?.skipped) skipping -= 1
      if (element?.style) styles.pop()
      if (element?.block) {
        flush(element.block)
        open.pop()
      }
    }
  })
  parser.end(html)
  flush(root)
  return blocks
}
