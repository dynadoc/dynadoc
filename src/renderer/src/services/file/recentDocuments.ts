// The recent documents as the File menu shows them: what they are, where they
// are, and under which day. Plain functions, so the smoke test can load them.

import type { RecentDocumentEntry } from '../../stores/common.store'

export type DocumentKind =
  'document' | 'sheet' | 'slide' | 'design' | 'pdf' | 'image' | 'web' | 'secured' | 'other'

export type RecentRow = {
  entry: RecentDocumentEntry
  name: string
  kind: DocumentKind
  /** The folder it is in; empty for a document that was never saved. */
  folder: string
  place: 'disk' | 'cloud' | 'unsaved'
  when: Date | null
  pinned: boolean
}

export type RecentGroup = {
  id: 'pinned' | 'today' | 'yesterday' | 'week' | 'older'
  rows: RecentRow[]
}

const KINDS: Record<string, DocumentKind> = {
  docx: 'document',
  doc: 'document',
  odt: 'document',
  rtf: 'document',
  txt: 'document',
  md: 'document',
  xddoc: 'document',
  sddoc: 'secured',
  xlsx: 'sheet',
  xls: 'sheet',
  ods: 'sheet',
  csv: 'sheet',
  sheet: 'sheet',
  pptx: 'slide',
  ppt: 'slide',
  odp: 'slide',
  slide: 'slide',
  pdf: 'pdf',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  svg: 'image',
  html: 'web',
  htm: 'web'
}
const CONTENT: Record<string, DocumentKind> = { sheet: 'sheet', slide: 'slide', design: 'design' }

/** The text of a document is an index.html in its folder: never shown by that name. */
const ENTRY_FILE = /^index\.(html?|md|sddoc|xddoc)$/i

const slashes = (path?: string | null): string => (path || '').replace(/\\/g, '/')
export const baseName = (path: string): string =>
  slashes(path).replace(/\/+$/, '').split('/').pop() || ''
export const folderOf = (path: string): string => {
  const cut = slashes(path).replace(/\/+$/, '').lastIndexOf('/')
  return cut > 0 ? path.slice(0, cut) : path.slice(0, cut + 1)
}
const extensionOf = (path: string): string => /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase() || ''

/** The file the user knows, rather than the working copy of its text. */
export function userPath(
  entry: Pick<RecentDocumentEntry, 'path' | 'parentPath' | 'sourcePath'>
): string {
  const { path, parentPath, sourcePath } = entry
  if (sourcePath) return sourcePath
  return parentPath && ENTRY_FILE.test(baseName(path)) ? parentPath : path || parentPath || ''
}

export function kindOf(entry: RecentDocumentEntry): DocumentKind {
  const file = userPath(entry)
  const extension = extensionOf(file)
  if (extension === 'sddoc') return 'secured'
  const content = CONTENT[entry.contentType || '']
  if (content) return content
  if (ENTRY_FILE.test(baseName(file))) return 'document'
  return KINDS[extension] || (extension ? 'other' : 'document')
}

export function toRow(
  entry: RecentDocumentEntry,
  { cacheDir = '', pinned = false, isDesktop = true } = {}
): RecentRow {
  const file = userPath(entry)
  const isWorkingCopy = !!cacheDir && slashes(file).startsWith(slashes(cacheDir))
  const place = entry.remotePath || entry.remoteRef || !isDesktop ? 'cloud' : 'disk'
  const fileName = baseName(file)
  const name =
    ENTRY_FILE.test(fileName) || !fileName ? entry.name || baseName(folderOf(file)) : fileName
  const date = entry.openedAt || entry.updatedAt
  const when = date ? new Date(date) : null
  return {
    entry,
    name,
    kind: kindOf(entry),
    folder: isWorkingCopy || place === 'cloud' ? '' : folderOf(file),
    place: place === 'disk' && isWorkingCopy ? 'unsaved' : place,
    when: when && !Number.isNaN(when.getTime()) ? when : null,
    pinned
  }
}

const startOfDay = (date: Date): number =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

export function groupRecent(rows: RecentRow[], now: Date = new Date()): RecentGroup[] {
  const today = startOfDay(now)
  const yesterday = startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))
  const week = startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6))
  const groups: Record<RecentGroup['id'], RecentRow[]> = {
    pinned: [],
    today: [],
    yesterday: [],
    week: [],
    older: []
  }
  const sorted = [...rows].sort((a, b) => (b.when?.getTime() || 0) - (a.when?.getTime() || 0))
  for (const row of sorted) {
    const time = row.when?.getTime() || 0
    if (row.pinned) groups.pinned.push(row)
    else if (time >= today) groups.today.push(row)
    else if (time >= yesterday) groups.yesterday.push(row)
    else if (time >= week) groups.week.push(row)
    else groups.older.push(row)
  }
  return (Object.keys(groups) as RecentGroup['id'][])
    .map((id) => ({ id, rows: groups[id] }))
    .filter((group) => group.rows.length)
}

/** Each word must be in the name or the folder: "budget 2026" finds "2026/Budget.xddoc". */
export function searchRecent(rows: RecentRow[], query: string): RecentRow[] {
  const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const words = plain(query).split(/\s+/).filter(Boolean)
  if (!words.length) return rows
  return rows.filter((row) => {
    const text = plain(`${row.name} ${row.folder}`)
    return words.every((word) => text.includes(word))
  })
}
