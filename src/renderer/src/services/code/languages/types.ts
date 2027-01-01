// What the code pane needs to know of a language other than HTML.
//
// The document itself is what is kept: a language is only a way to show its
// blocks and to read them back. What a language cannot say is shown as HTML.

import type { HtmlProblem } from '../htmlProblem'

export type CodeLanguageId = 'html' | 'markdown' | 'pug'

export type CodeProblem =
  | HtmlProblem
  | {
      offset: number
      length: number
      /** `script` is code to run, `indent` a line that does not line up. */
      kind: 'script' | 'indent' | 'line'
      tag: string
    }

/** `isMarkup`: written as HTML, so that it says all there is to say. */
export type CodeSegment = { html: string; isMarkup: boolean }

export type CodeReader = {
  /** The block of code of this document, as HTML. */
  fence: (language: string, text: string) => string
}

export interface CodeLanguage {
  id: Exclude<CodeLanguageId, 'html'>
  /** What comes after a block, next to its line end. */
  after: string
  /** How many ways there are to print a block, the easiest to read first. */
  ways: number
  /** One block, or null where this way cannot say it. */
  print(root: ChildNode, way: number): string | null
  /** HTML that is shown as it is. */
  markup(html: string): string
  /** A piece of HTML between words. */
  inline(element: Element): string
  /** Throws a `CodeError` where the text is not finished. */
  read(text: string, reader: CodeReader): CodeSegment[]
}

export class CodeError extends Error {
  constructor(readonly problem: CodeProblem) {
    super(problem.kind)
  }
}

export const VOID_TAGS = new Set(
  'area base br col embed hr img input link meta param source track wbr'.split(' ')
)

export const escapeText = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\u00a0/g, '&nbsp;')

export const escapeValue = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/\u00a0/g, '&nbsp;')

export async function loadCodeLanguage(id: CodeLanguageId): Promise<CodeLanguage | null> {
  if (id === 'markdown') return (await import('./markdown')).markdown
  if (id === 'pug') return (await import('./pug')).pug
  return null
}
