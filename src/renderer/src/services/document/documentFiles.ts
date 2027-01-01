/**
 * The files of one document: which open tabs belong to it, and what its files
 * may be called.
 *
 * A document is a folder. Its `index.html` is the main file and every other
 * file in it is a child. The tabs of one document share that folder
 * (`cachePath`), and that is the only thing that says they belong together:
 * the path a child was opened with is not (it was the user's file, the main
 * file, a folder or another child, depending on where the click came from).
 *
 * Kept free of imports so it can be checked without starting the app
 * (tests/smoke/document-files.test.mjs).
 */

export type DocumentPlace = {
  /** The working folder of the document. */
  cachePath: string
  cacheDirPath: string
  /** What its files are saved into: the user's file, or the main file before that. */
  parentPath: string
}

type OpenDocument = Partial<DocumentPlace> & {
  path?: string | null
  isFilePartOfAParentDocument?: () => unknown
}
type OpenTab = { isActive?: boolean | null; document?: OpenDocument | null } | null | undefined

const slashed = (path?: string | null): string =>
  String(path ?? '')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')

/** `path` is `folder`, or is somewhere in it. */
export function isInside(folder?: string | null, path?: string | null): boolean {
  const [root, file] = [slashed(folder), slashed(path)]
  return Boolean(root) && (file === root || file.startsWith(`${root}/`))
}

const isChild = (tab: OpenTab): boolean => Boolean(tab?.document?.isFilePartOfAParentDocument?.())

/** Every open tab of the document `tab` belongs to, `tab` included. */
export function tabsOfDocument<T extends OpenTab>(tabs: readonly T[], tab: T): T[] {
  const folder = slashed(tab?.document?.cachePath)
  if (!folder) return [tab]
  return tabs.filter((other) => slashed(other?.document?.cachePath) === folder)
}

/** The tab of the main file of the document `tab` belongs to, when it is open. */
export function mainTabOf<T extends OpenTab>(tabs: readonly T[], tab: T): T | undefined {
  return tabsOfDocument(tabs, tab).find((other) => !isChild(other))
}

/** The document, among the open ones, that holds the file at `path`. */
export function placeOfFile(tabs: readonly OpenTab[], path: string): DocumentPlace | null {
  const holding = tabs
    .filter((tab) => {
      const { cachePath, path: own } = tab?.document ?? {}
      return isInside(cachePath, path) && slashed(own) !== slashed(path)
    })
    // The deepest folder first; in it, the main file before a child.
    .sort(
      (a, b) =>
        slashed(b?.document?.cachePath).length - slashed(a?.document?.cachePath).length ||
        Number(isChild(a)) - Number(isChild(b))
    )[0]
  const document = holding?.document
  if (!document?.cachePath) return null
  const parentPath = (isChild(holding) ? document.parentPath : document.path) || ''
  return parentPath
    ? { cachePath: document.cachePath, cacheDirPath: document.cacheDirPath || '', parentPath }
    : null
}

/**
 * An open file of the document at `path` (the user's file, or the main page in
 * its working folder) when the main page itself is not open. What is not saved
 * yet is in that folder: opening the user's file again would not show it.
 */
export function childOfClosedDocument<T extends OpenTab>(
  tabs: readonly T[],
  path: string
): T | undefined {
  const wanted = slashed(path)
  return tabs.find(
    (tab) =>
      isChild(tab) &&
      (slashed(tab?.document?.parentPath) === wanted ||
        `${slashed(tab?.document?.cachePath)}/index.html` === wanted) &&
      !mainTabOf(tabs, tab)
  )
}

// -------------------------------------------------------------------- names

/** Files the app writes beside a file of the document, under the same name. */
const SIDECARS = ['info.json', 'config.json', 'systeminfo.json', 'meta.json']
// `a.fr.json` is the page `a.html` in French.
const LANGUAGE = /^[a-z]{2,3}(-[a-z0-9]{2,8})?\.json$/i
const HTML = '.html'
// Windows refuses these names, whatever the extension.
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i

export const extensionOf = (name: string): string => /[^.](\.[^.]+)$/.exec(name)?.[1] ?? ''
export const withoutExtension = (name: string): string =>
  name.slice(0, name.length - extensionOf(name).length)

/**
 * The files beside `name` that go with it when it is renamed, moved, copied or
 * deleted. Only a page has some; `a.html` leaves those of `a.b.html` alone.
 */
export function sidecarsOf(name: string, folder: readonly string[]): string[] {
  if (extensionOf(name).toLowerCase() !== HTML) return []
  const base = withoutExtension(name)
  return [
    ...SIDECARS.map((suffix) => `${base}.${suffix}`).filter((file) => folder.includes(file)),
    ...folder.filter(
      (file) => file.startsWith(`${base}.`) && LANGUAGE.test(file.slice(base.length + 1))
    )
  ]
}

/** Is `name` one of the files the app keeps beside a page, to be hidden in lists? */
export function isSidecar(name: string, folder: readonly string[]): boolean {
  const suffix =
    SIDECARS.find((ending) => name.endsWith(`.${ending}`)) ??
    /\.([^.]+\.json)$/.exec(name)?.[1].match(LANGUAGE)?.[0]
  return Boolean(suffix) && folder.includes(name.slice(0, -suffix!.length - 1) + HTML)
}

/** A file named like the translation of a page; `data.raw.json` is named like one too. */
export function maybeTranslation(name: string, folder: readonly string[]): boolean {
  const ending = /\.([^.]+\.json)$/.exec(name)?.[1] ?? ''
  return LANGUAGE.test(ending) && isSidecar(name, folder)
}

/** A translation holds a text of the editor. Any other JSON is a file of the user. */
export function isTranslationText(text: string): boolean {
  try {
    return (JSON.parse(text) as { type?: unknown } | null)?.type === 'doc'
  } catch {
    return false
  }
}

/** Something else than a translation is in the file: it is never written over. */
export function isOwnText(text: unknown): boolean {
  return typeof text === 'string' && text.trim() !== '' && !isTranslationText(text)
}

/** What is wrong with a name, as a message to translate; '' when nothing is. */
export function nameProblem(
  name: string,
  { siblings = [], current = '' }: { siblings?: readonly string[]; current?: string } = {}
): string {
  const trimmed = name.trim()
  if (!trimmed) return 'Type a name.'
  if (trimmed.length > 200) return 'This name is too long.'
  // eslint-disable-next-line no-control-regex
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(trimmed))
    return 'A name cannot have any of these characters: < > : " / \\ | ? *'
  if (trimmed.startsWith('.') || trimmed.endsWith('.'))
    return 'A name cannot start or end with a dot.'
  if (RESERVED.test(trimmed) || /^index\.html$/i.test(trimmed))
    return 'This name is reserved. Choose another one.'
  const same = (other: string): boolean => other.toLowerCase() === trimmed.toLowerCase()
  if (siblings.some((other) => same(other) && other !== current))
    return 'This name is already used in this folder.'
  return ''
}

/** Does `name` say what kind of file it is? `v1.2` does not. */
export const hasFileType = (name: string): boolean =>
  /^\.(?=.*[a-z])[a-z0-9]{1,10}$/i.test(extensionOf(name))

/** `name`, or the first of `name 2`, `name 3`… that is free. */
export function freeName(name: string, siblings: readonly string[]): string {
  const taken = new Set(siblings.map((other) => other.toLowerCase()))
  const extension = extensionOf(name)
  const base = withoutExtension(name)
  let candidate = name
  for (let n = 2; taken.has(candidate.toLowerCase()); n += 1) candidate = `${base} ${n}${extension}`
  return candidate
}

/** The name to give a file renamed to `typed`: its extension stays when none is typed. */
export function renamed(typed: string, current: string, isFolder: boolean): string {
  const name = typed.trim()
  if (isFolder) return name
  const extension = extensionOf(current)
  // A page is shown without its extension, so what follows a dot is part of its name.
  if (extension.toLowerCase() === HTML)
    return name.toLowerCase().endsWith(HTML) ? name : name + extension
  return hasFileType(name) ? name : name + extension
}

const TRANSLATION = /^index\.([a-z]{2,3}(?:-[a-z0-9]{2,8})?)\.json$/i

/** The language of a translation of the main page (`index.fr.json`); '' for other files. */
export const translationOf = (name: string): string => TRANSLATION.exec(name)?.[1] ?? ''

/** Files and folders of the app itself, shown only when asked for. */
export function isTechnical(name: string, siblings: readonly string[], isRoot: boolean): boolean {
  if (isRoot && translationOf(name)) return false
  if (isSidecar(name, siblings) || /\.bg\.design\.json$/i.test(name)) return true
  if (!isRoot) return false
  return (
    /^(assets|history|snapshots|meta-inf|mimetype|manifest\.json|vars\.json|undo_redo_stack\.json|systeminfo\.json)$/i.test(
      name
    ) ||
    (/^index\./i.test(name) && !/^index\.html$/i.test(name))
  )
}

type NamedTab = {
  id: string
  title: string
  isChild?: boolean
  documentName: string
  documentPath: string
}

/** Two tabs of one name say which document, or which folder of it, they are in. */
export function tabSuffix(tab: NamedTab, tabs: readonly NamedTab[]): string {
  const same = tabs.filter((other) => other.title === tab.title && other.id !== tab.id)
  if (!tab.isChild || !same.length) return ''
  return same.some((other) => other.documentName === tab.documentName)
    ? (tab.documentPath.split(/[\\/]/).at(-2) ?? '')
    : tab.documentName
}

const KNOWN_TYPE = /\.(html?|xddoc|sddoc)$/i

/**
 * What a file is called on the screen. A page or a document has no ending there, the main page
 * has the name of its document, and a translation that of its page; `memo.txt` stays as it is.
 */
export function shownName(path: string): string {
  const parts = slashed(path).split('/')
  const name = parts.pop() ?? ''
  const page = name.replace(/\.([^.]+\.json)$/i, (all, end) => (LANGUAGE.test(end) ? HTML : all))
  return (/^index\.html?$/i.test(page) && parts.at(-1)) || page.replace(KNOWN_TYPE, '')
}

/** The same for a whole path: `Report/index.html` is `Report`. */
export function shownPath(path: string, separator = ' › '): string {
  const parts = slashed(path).split('/')
  const name = shownName(path)
  const folders = parts.slice(0, name === parts.at(-2) && /^index\./i.test(parts.at(-1)!) ? -2 : -1)
  return [...folders, name].filter(Boolean).join(separator)
}

/** `fr` in the language of the reader: French. */
export function languageName(code: string, reader?: string | null): string {
  try {
    return new Intl.DisplayNames([reader || 'en'], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}
