import { nodeApi } from '../../utils/shims/node'
import { TreeActions } from '../../utils/treeActions'
import Utils from '../../utils/Utils'
import type { DocumentContentType } from '../../models/Document'
import { replaceTextFromFile } from '../../utils/localTextState'
import { withoutLookalikes } from './ownFiles'
import { freeName, hasFileType, isTechnical, sidecarsOf, withoutExtension } from './documentFiles'

export type FileKind = {
  id: string
  label: string
  /** The name proposed for a new one. */
  name: string
  icon: string
  color: string
  extension: string
  /** A page that the editors of the app open. */
  contentType?: DocumentContentType
}

const page = (
  id: DocumentContentType,
  label: string,
  name: string,
  icon: string,
  tile: string
): FileKind => ({
  id: String(id),
  label,
  name,
  icon,
  color: `var(--brand-tile-${tile})`,
  extension: Utils.DOCUMENT_FILE_EXTENSION,
  contentType: id
})

export const FILE_KINDS: FileKind[] = [
  page('text', 'Text page', 'New page', 'ph-file-text', 'document'),
  page('sheet', 'Spreadsheet', 'New spreadsheet', 'ph-table', 'spreadsheet'),
  page('slide', 'Presentation', 'New presentation', 'ph-presentation-chart', 'presentation'),
  page('design', 'Design', 'New design', 'ph-paint-brush-broad', 'design'),
  page('form', 'Form', 'New form', 'ph-textbox', 'form'),
  {
    id: 'markdown',
    label: 'Markdown',
    name: 'Notes',
    icon: 'ph-markdown-logo',
    color: 'var(--accent-text)',
    extension: '.md'
  },
  {
    id: 'plain',
    label: 'Plain text',
    name: 'New text',
    icon: 'ph-text-align-left',
    color: 'var(--accent-text)',
    extension: '.txt'
  },
  {
    id: 'code',
    label: 'Code or data',
    name: 'script',
    icon: 'ph-code',
    color: 'var(--accent-text)',
    extension: '.js'
  }
]

export const CODE_EXTENSIONS = [
  '.js',
  '.ts',
  '.json',
  '.css',
  '.xml',
  '.yaml',
  '.csv',
  '.py',
  '.sql',
  '.sh'
]

/** The name of the file for what was typed: a page always is one, others keep a typed type. */
export function fileNameFor(typed: string, kind: FileKind, extension = kind.extension): string {
  const name = typed.trim()
  if (!name) return ''
  if (name.toLowerCase().endsWith(extension)) return name
  return !kind.contentType && hasFileType(name) ? name : name + extension
}

/** Names of a folder; an unreadable one has none. */
export async function namesIn(folder: string): Promise<string[]> {
  try {
    return ((await nodeApi.fsPromises.readdir(folder)) || []) as string[]
  } catch {
    return []
  }
}

export type ListedFile = {
  name: string
  path: string
  isFolder: boolean
  /** The folder it is in, from the document: '' or `notes/drafts`. */
  folder: string
  isMainFile: boolean
  isTechnical: boolean
  /** What kind of page it is. */
  contentType?: string
}

async function contentTypeOf(folder: string, sidecar?: string): Promise<string | undefined> {
  if (!sidecar) return undefined
  try {
    const text = await nodeApi.fsPromises.readFile(nodeApi.path.join(folder, sidecar), 'utf-8')
    return JSON.parse(String(text)).contentType
  } catch {
    return undefined
  }
}

/** Every file and folder of a document: folders first, then by name. */
export async function listDocument(root: string, maxDepth = 8): Promise<ListedFile[]> {
  const found: ListedFile[] = []
  const walk = async (
    dir: string,
    folder: string,
    depth: number,
    technical: boolean
  ): Promise<void> => {
    const entries = ((await window.api.readDir(dir).catch(() => [])) || []) as FileNodeOnDisk[]
    // The drive of the web says `is_dir`.
    const nodes = entries.map((entry) => ({
      ...entry,
      isFolder: entry.isFolder ?? entry.is_dir ?? false
    }))
    const names = nodes.map((node) => node.name)
    const own = await withoutLookalikes(dir, names)
    const order = (node: { name: string; isFolder: boolean }): number =>
      !folder && isMain(node.name) ? 0 : node.isFolder ? 1 : 2
    nodes.sort(
      (a, b) =>
        order(a) - order(b) ||
        withoutExtension(a.name).localeCompare(withoutExtension(b.name), undefined, {
          numeric: true
        })
    )
    for (const { name, path, isFolder } of nodes) {
      if (name.startsWith('.')) continue
      const info = sidecarsOf(name, own).find((file) => file.endsWith('.info.json'))
      const isOurs = technical || (own.includes(name) && isTechnical(name, names, !folder))
      found.push({
        name,
        path,
        isFolder,
        folder,
        isMainFile: !folder && !isFolder && isMain(name),
        isTechnical: isOurs,
        contentType: await contentTypeOf(dir, isOurs ? undefined : info)
      })
      if (isFolder && depth < maxDepth) {
        await walk(path, folder ? `${folder}/${name}` : name, depth + 1, isOurs)
      }
    }
  }
  await walk(root, '', 0, false)
  return found
}

type FileNodeOnDisk = { name: string; path: string; isFolder?: boolean; is_dir?: boolean }
const isMain = (name: string): boolean => name.toLowerCase() === Utils.MAIN_DOCUMENT_FILE

/** Makes the file, and the folders it is in. */
export async function createDocumentFile(
  folder: string,
  name: string,
  kind: FileKind
): Promise<string> {
  const path = nodeApi.path.join(folder, name)
  await TreeActions.writeNewFile(path, '', false, kind.contentType)
  return path
}

export async function createDocumentFolder(folder: string, name: string): Promise<string> {
  const path = nodeApi.path.join(folder, name)
  await nodeApi.fsPromises.mkdir(path, { recursive: true })
  return path
}

/** Copies files picked on the computer or the phone into the document. */
export async function addFilesTo(folder: string, files: File[]): Promise<string[]> {
  const names = await namesIn(folder)
  const added: string[] = []
  await nodeApi.fsPromises.mkdir(folder, { recursive: true })
  for (const file of files) {
    // `index.html` would be taken for the main file of a document.
    const wanted = /^index\.html$/i.test(file.name) ? `page ${file.name}` : file.name
    const name = freeName(wanted.replace(/[<>:"/\\|?*]/g, '-').replace(/^\.+/, ''), names)
    const path = nodeApi.path.join(folder, name)
    await nodeApi.fsPromises.writeFile(path, new Uint8Array(await file.arrayBuffer()))
    replaceTextFromFile(path)
    names.push(name)
    added.push(path)
  }
  return added
}
