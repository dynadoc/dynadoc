/** To read the parts of a Word file by their name, whatever its prefix. */
export const isElement = (node: Node): node is Element => node.nodeType === 1
export const child = (parent: Element | null | undefined, name: string): Element | null =>
  [...(parent?.childNodes ?? [])].filter(isElement).find(({ localName }) => localName === name) ??
  null
export const inside = (parent: Element | Document | null | undefined, name: string): Element[] => [
  ...(parent?.getElementsByTagNameNS('*', name) ?? [])
]
export const valueOf = (element: Element | null | undefined, name: string): string | null =>
  [...(element?.attributes ?? [])].find(({ localName }) => localName === name)?.value ?? null
export const above = (element: Element, name: string): Element | null => {
  let parent = element.parentElement
  while (parent && parent.localName !== name) parent = parent.parentElement
  return parent
}
