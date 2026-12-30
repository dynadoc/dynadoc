/**
 * A small XML reader for the parts of .docx and .odt files.
 *
 * Only what those need: elements with their prefixes as written, attributes and
 * text. A DOCTYPE is skipped, so a file cannot define entities of its own.
 */
export type XmlElement = {
  name: string
  attributes: Record<string, string>
  children: XmlNode[]
}
export type XmlNode = XmlElement | string

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

const decode = (text: string): string =>
  text.includes('&')
    ? text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
        if (name[0] !== '#') return NAMED[name] ?? whole
        const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1))
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
      })
    : text

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<\/[^>]*>|<([^\s/>]+)((?:"[^"]*"|'[^']*'|[^>"'])*)>|[^<]+/g

export function parseXml(xml: string): XmlElement {
  const root: XmlElement = { name: '', attributes: {}, children: [] }
  const open = [root]
  for (const [token, cdata, name, rest] of xml.matchAll(TOKEN)) {
    const parent = open[open.length - 1]
    if (cdata !== undefined) parent.children.push(cdata)
    else if (name) {
      const element: XmlElement = { name, attributes: {}, children: [] }
      for (const [, key, double, single] of rest.matchAll(
        /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
      ))
        element.attributes[key] = decode(double ?? single)
      parent.children.push(element)
      if (!rest.endsWith('/')) open.push(element)
    } else if (token.startsWith('</')) {
      if (open.length > 1) open.pop()
    } else if (token[0] !== '<') parent.children.push(decode(token))
  }
  return root
}

export const elements = (node: XmlElement | undefined): XmlElement[] =>
  (node?.children ?? []).filter((child): child is XmlElement => typeof child !== 'string')

export const child = (node: XmlElement | undefined, name: string): XmlElement | undefined =>
  elements(node).find((item) => item.name === name)

/** All the elements of that name, at any depth, in the order of the text. */
export function descendants(node: XmlElement | undefined, name: string): XmlElement[] {
  const found: XmlElement[] = []
  const waiting = elements(node).reverse()
  while (waiting.length) {
    const item = waiting.pop()!
    if (item.name === name) found.push(item)
    waiting.push(...elements(item).reverse())
  }
  return found
}
