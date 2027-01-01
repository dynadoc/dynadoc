import DOMPurify, { type Config } from 'dompurify'

/**
 * HTML that comes out of a document and is displayed outside the editor: a
 * rich text variable, a reference to another block, a translation preview.
 *
 * Whoever wrote the document wrote this HTML, and a page of this application
 * can reach the user's files, so nothing in it may run. Formatting has to
 * survive, including the application's own tags (`<sheet>`, `<shield>`...) and
 * their attributes, so tags and attributes are kept unless they can run or
 * load something, instead of being checked against a list.
 *
 * The page's Content-Security-Policy (`script-src-attr 'none'`) is the second
 * line of defence, for the places that do not come through here.
 */
const ACTIVE_TAGS = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'webview',
  'portal',
  'base',
  'meta',
  'link',
  'style',
  'template',
  'noscript',
  'form',
  // SVG elements that load HTML or change attributes after the fact.
  'foreignobject',
  'use',
  'animate',
  'animatemotion',
  'animatetransform',
  'set'
])

const CONFIG: Config = {
  ADD_TAGS: (tag: string) => !ACTIVE_TAGS.has(tag.toLowerCase()),
  ADD_ATTR: (attribute: string) => !/^on|^srcdoc$|^formaction$/i.test(attribute),
  FORBID_TAGS: [...ACTIVE_TAGS],
  FORBID_ATTR: ['srcdoc', 'formaction'],
  // Web links, the application's asset scheme, inline images, relative paths.
  ALLOWED_URI_REGEXP:
    /^(?:(?:https?|mailto|tel|ddoc|blob):|data:(?:image\/(?!svg)|video\/|audio\/)|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  RETURN_TRUSTED_TYPE: false
}

export function sanitizeDocumentHtml(html: unknown): string {
  if (typeof html !== 'string' || !html) return ''
  // Most values are a word or a number: skip the parser for them.
  if (!html.includes('<')) return html
  return DOMPurify.sanitize(html, CONFIG) as string
}
