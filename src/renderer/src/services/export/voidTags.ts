// The name ends there: `<col` is also the start of `<colgroup`. A `>` may be inside quotes.
const VOID_TAG =
  /<(link|meta|img|br|hr|input|source|track|col|base|param|embed|wbr)(?=[\s/>])((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi

/** Word's converter reads XHTML: tags without content have to be closed. */
export const closeVoidTags = (html: string): string =>
  html.replace(VOID_TAG, (match, tag: string, attributes: string) =>
    attributes.trim().endsWith('/') ? match : `<${tag}${attributes}/>`
  )
