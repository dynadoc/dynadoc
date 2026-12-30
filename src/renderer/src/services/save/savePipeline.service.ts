import { get } from 'svelte/store'
import { _ } from 'svelte-i18n'
import toast from 'svelte-hot-french-toast'
import Platform from '../../libs/platform'
import EditorHelpers from '../../utils/EditorHelpers'
import Utils from '../../utils/Utils'
import { _$_documentEditorsList } from '../../stores/editor.store'
import { _$_currentView, _$_lastSaveDirectory } from '../../stores/common.store'
import type { DocumentEditorModel } from '../../models/Document'
import EditorCommonUtils from '../../utils/common.utils'
import { isSecureLeaseAvailable, notifySecureLeaseRequired } from '../../stores/secureLease.store'
import { nodeApi } from '../../utils/shims/node'
import {
  claimFolderIfFree,
  compareArchive,
  forgetLocalText,
  replaceTextFromFile
} from '../../utils/localTextState'
import { buildCollabDocId } from '../../utils/collabUtils'

// const nodeApi = typeof window !== 'undefined' ? (window as any).node : undefined
// const fs = nodeApi?.fs
// const path = nodeApi?.path

export type SaveFormat =
  | `${typeof Utils.DYNADOC_EXTENSIONS_FORMAT.default}`
  | `${typeof Utils.DYNADOC_EXTENSIONS_FORMAT.secured}`
  | `${typeof Utils.OFFICE_EXTENSIONS_FORMAT.word}`
  | `${typeof Utils.OFFICE_EXTENSIONS_FORMAT.excel}`
  | `${typeof Utils.OFFICE_EXTENSIONS_FORMAT.powerpoint}`

export const SAVE_FORMATS: { label: string; ext: string; format: SaveFormat }[] = [
  {
    label: 'DDoc',
    ext: Utils.DYNADOC_EXTENSIONS.default,
    format: Utils.DYNADOC_EXTENSIONS_FORMAT.default
  },
  {
    label: 'Secured DDoc',
    ext: Utils.DYNADOC_EXTENSIONS.secured,
    format: Utils.DYNADOC_EXTENSIONS_FORMAT.secured
  }
  // { label: 'Word', ext: Utils.OFFICE_EXTENSIONS.word, format: Utils.OFFICE_EXTENSIONS_FORMAT.word },
  // { label: 'Excel', ext: Utils.OFFICE_EXTENSIONS.excel, format: Utils.OFFICE_EXTENSIONS_FORMAT.excel },
  // { label: 'PowerPoint', ext: Utils.OFFICE_EXTENSIONS.powerpoint, format: Utils.OFFICE_EXTENSIONS_FORMAT.powerpoint }
]

const AUTOSAVE_INTERVAL_MS = 60_000
const AUTOSAVE_MAX_SNAPSHOTS = 15
const SNAPSHOT_IDLE_MS = 20_000
/** Total size of a document's versions; the newest three are always kept. */
const AUTOSAVE_MAX_TOTAL_BYTES = 2 * 1024 * 1024 * 1024
const AUTOSAVE_MIN_KEPT = 3
/** On the web a version is packed by the server and stored on the user's drive. */
const WEB_MAX_SNAPSHOTS = 5
const WEB_SNAPSHOT_INTERVAL_MS = 10 * 60_000
const isDesktopPlatform = (): boolean =>
  Platform.getPlatform() === Platform.SUPPORTED_PLATFORMS.desktop
/** A version that took long to write waits this many times longer for the next. */
const AUTOSAVE_COST_FACTOR = 20
const SNAPSHOT_STATE_FILE = 'snapshot-state.json'
const autosaveTimers = new Map<string, number>()
const sessionId = `${Date.now()}-${Math.random().toString(36).slice(2)}`

export const getSaveSessionId = () => sessionId

export const readStoreValue = <T>(store): T => {
  let value: T = null
  try {
    const unsubscribe = store.subscribe((v) => (value = v))
    unsubscribe?.()
  } catch {
    // ignore
  }
  return value
}

const getSnapshotRoot = async (documentEditor: DocumentEditorModel) => {
  if (!nodeApi.path) return ''
  const cacheDir = (await window.api?.getCacheDir()) || ''
  const docId = documentEditor?.document?.uuid || documentEditor?.uuid || 'unknown'
  return nodeApi.path.join(cacheDir, 'snapshots', docId)
}

type SnapshotEntry = {
  path: string
  createdAt: string
  /**
   * The archive holds every file of the document. Versions written before this
   * flag existed hold only the files changed since the one before them.
   */
  complete?: boolean
  /** The version is only the text of this file of the document (web). */
  textOf?: string
}

const readSnapshotIndex = async (snapshotRoot: string): Promise<SnapshotEntry[]> => {
  if (!nodeApi.fsPromises || !nodeApi.path) return []
  const indexPath = nodeApi.path.join(snapshotRoot, 'index.json')
  if (!(await nodeApi.fsPromises.exists(indexPath))) return []
  try {
    const raw = await nodeApi.fsPromises.readFile(indexPath, 'utf-8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

const writeSnapshotIndex = async (
  snapshotRoot: string,
  entries: SnapshotEntry[]
): Promise<void> => {
  if (!nodeApi.fsPromises || !nodeApi.path) return
  const indexPath = nodeApi.path.join(snapshotRoot, 'index.json')
  await nodeApi.fsPromises.mkdir(snapshotRoot, { recursive: true })
  await nodeApi.fsPromises.writeFile(indexPath, JSON.stringify(entries, null, 2))
}

type SnapshotState = {
  lastSnapshotAt?: number
  lastDurationMs?: number
  fileMtimes?: Record<string, number>
}

const readSnapshotState = async (snapshotRoot: string): Promise<SnapshotState> => {
  if (!nodeApi.fsPromises || !nodeApi.path) return {}
  const statePath = nodeApi.path.join(snapshotRoot, SNAPSHOT_STATE_FILE)
  if (!(await nodeApi.fsPromises.exists(statePath))) return {}
  try {
    const raw = await nodeApi.fsPromises.readFile(statePath, 'utf-8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

const writeSnapshotState = async (snapshotRoot: string, state: SnapshotState) => {
  if (!nodeApi.fsPromises || !nodeApi.path) return
  const statePath = nodeApi.path.join(snapshotRoot, SNAPSHOT_STATE_FILE)
  await nodeApi.fsPromises.mkdir(snapshotRoot, { recursive: true })
  await nodeApi.fsPromises.writeFile(statePath, JSON.stringify(state, null, 2))
}

const resolveSnapshotSourceRoot = async (doc) => {
  if (!nodeApi.fsPromises || !nodeApi.path) return ''
  const candidates = [doc.cachePath, doc.cacheDirPath, doc.dirPath, doc.path]
  for (const candidate of candidates) {
    if (!candidate || !(await nodeApi.fsPromises.exists(candidate))) continue
    try {
      const stat = await nodeApi.fsPromises.stat(candidate)
      return stat.isDirectory() ? candidate : nodeApi.path.dirname(candidate)
    } catch {
      // ignore
    }
  }
  return ''
}

const scanSnapshotFiles = async (rootDir: string, previous: Record<string, number> = {}) => {
  if (!nodeApi.fsPromises || !nodeApi.path) {
    return { changedFiles: [], fileMtimes: {}, latestMtime: 0 }
  }
  const ignoreDirs = new Set(['.ddoc-history', '.history', '.git', '.dynadoc', 'snapshots'])
  const fileMtimes: Record<string, number> = {}
  const changedFiles: { fullPath: string; relPath: string; mtimeMs: number }[] = []
  let latestMtime = 0

  const walk = async (dir: string) => {
    const entries = await nodeApi.fsPromises.readdir(dir)
    for (const entry of entries) {
      const name = typeof entry === 'string' ? entry : entry?.name
      if (!name) continue
      const fullPath = nodeApi.path.join(dir, name)
      let stat: any
      try {
        stat = await nodeApi.fsPromises.stat(fullPath)
      } catch {
        continue
      }
      if (stat.isDirectory()) {
        if (ignoreDirs.has(name)) continue
        await walk(fullPath)
        continue
      }
      if (!stat.isFile()) continue
      const relPath = nodeApi.path.relative(rootDir, fullPath)
      const mtimeMs = stat.mtimeMs || stat.mtime?.getTime?.() || 0
      fileMtimes[relPath] = mtimeMs
      if (mtimeMs > latestMtime) latestMtime = mtimeMs
      if (!previous[relPath] || mtimeMs > previous[relPath]) {
        changedFiles.push({ fullPath, relPath, mtimeMs })
      }
    }
  }

  await walk(rootDir)
  return { changedFiles, fileMtimes, latestMtime }
}

/** Cut: with the date, a long name would be longer than a disk accepts. */
const versionName = (doc: { name?: string }): string =>
  [...(doc.name || 'Untitled')].slice(0, 50).join('')

const packSnapshotFolder = (
  folderPath: string,
  outputFile: string,
  isSecured: boolean
): Promise<string> => window.api.ddocify(folderPath, outputFile, isSecured)

let saveInFlight: Promise<unknown> | null = null

/**
 * Saves the active document. A save requested while another is still running
 * (a second Ctrl+S, the menu accelerator and the page shortcut both firing,
 * a double click on the save button) joins the running one instead of opening
 * a second dialog or writing the file twice.
 */
export function saveActiveDocument(options?: {
  saveAs?: boolean
  saveAsSecured?: boolean
  outputPath?: string
  require2fa?: boolean
}): Promise<unknown> {
  if (saveInFlight) return saveInFlight
  const run = runSaveActiveDocument(options).finally(() => {
    if (saveInFlight === run) saveInFlight = null
  })
  saveInFlight = run
  return run
}

async function runSaveActiveDocument(options?: {
  saveAs?: boolean
  saveAsSecured?: boolean
  outputPath?: string
  require2fa?: boolean
}): Promise<unknown> {
  const active = _$_documentEditorsList.getActiveSync?.()
  if (!active) return false
  if (options?.saveAsSecured && !isSecureLeaseAvailable()) {
    await notifySecureLeaseRequired(
      'Secure saving is currently unavailable. Please renew your secure writing license.'
    )
    return false
  }
  if (await isWorkingCopyLost(active.document)) {
    // Nothing is left to save from. The editor keeps its text elsewhere too, and
    // shows it again on top of the file.
    await reopenIfReplaced(active)
    toast(get(_)('workingCopyRemade', { values: { name: active.document.name } }))
    return false
  }
  return EditorHelpers.saveDocumentEditor(active, options || false)
}

export async function saveDocumentWithFormatPicker(documentEditor: DocumentEditorModel) {
  /* if (!documentEditor?.document) return false
  const doc = documentEditor.document

  const lastDir = readStoreValue<string | null>(_$_lastSaveDirectory)
  const baseName = doc.name || 'Untitled'
  const rawExt = doc.extension || Utils.DYNADOC_EXTENSIONS.default
  const defaultExt = rawExt === Utils.MAIN_DOCUMENT_FILE_EXTENSION ? Utils.DYNADOC_EXTENSIONS.default : rawExt
  const defaultDir = lastDir || doc.dirPath || ''
  const defaultPath = defaultDir ? nodeApi.path.join(defaultDir, `${baseName}${defaultExt}`) : `${baseName}${defaultExt}`

  const formats = isSecureLeaseAvailable()
    ? SAVE_FORMATS
    : SAVE_FORMATS.filter((f) => f.format !== Utils.DYNADOC_EXTENSIONS_FORMAT.secured)

  const filters = formats.map((f) => ({
    name: `${f.label} (${f.ext})`,
    extensions: [f.ext.replace('.', '')]
  }))
  filters.push({ name: 'All Files', extensions: ['*'] })

  const outputPath = await window.api.saveDialogFile({
    title: 'Save As',
    defaultPath,
    filters
  }) */
  const outputPath = await EditorHelpers.saveDocumentPathPickerDialog(documentEditor)

  if (!outputPath) return false

  const ext = nodeApi.path.extname(outputPath)
  const saveAsSecured = ext === Utils.DYNADOC_EXTENSIONS.secured
  return EditorHelpers.saveDocumentEditor(documentEditor, {
    saveAs: true,
    saveAsSecured,
    outputPath
  })
}

/** Drops the oldest versions beyond the count and size limits. */
const trimSnapshots = async (entries: SnapshotEntry[]): Promise<SnapshotEntry[]> => {
  const kept: SnapshotEntry[] = []
  const maxCount = isDesktopPlatform() ? AUTOSAVE_MAX_SNAPSHOTS : WEB_MAX_SNAPSHOTS
  let totalBytes = 0
  for (const entry of entries) {
    const size = await nodeApi.fsPromises
      .stat(entry.path)
      .then((stat) => stat.size || 0)
      .catch(() => 0)
    totalBytes += size
    const fits =
      kept.length < AUTOSAVE_MIN_KEPT ||
      (kept.length < maxCount && totalBytes <= AUTOSAVE_MAX_TOTAL_BYTES)
    if (fits) {
      kept.push(entry)
      continue
    }
    try {
      if (await nodeApi.fsPromises.exists(entry.path)) await nodeApi.fsPromises.unlink(entry.path)
    } catch {
      // ignore
    }
  }
  return kept
}

/** Leftovers of interrupted runs: unprotected copies of the document's files. */
const removeSnapshotTempFolders = async (snapshotRoot: string): Promise<void> => {
  for (const entry of await nodeApi.fsPromises.readdir(snapshotRoot)) {
    const name = typeof entry === 'string' ? entry : entry?.name
    if (!name?.startsWith('tmp-')) continue
    await nodeApi.fsPromises
      .rm(nodeApi.path.join(snapshotRoot, name), { recursive: true, force: true })
      .catch(() => {})
  }
}

const copyFolderFiles = async (from: string, to: string): Promise<void> => {
  const { changedFiles } = await scanSnapshotFiles(from)
  for (const file of changedFiles) {
    const dest = nodeApi.path.join(to, file.relPath)
    await nodeApi.fsPromises.mkdir(nodeApi.path.dirname(dest), { recursive: true })
    await nodeApi.fsPromises.copyFile(file.fullPath, dest)
  }
}

/** One at a time: a restore and the timer would otherwise rewrite one index. */
let snapshotQueue: Promise<unknown> = Promise.resolve()

/**
 * Writes a version of the document that can be restored on its own.
 *
 * `force` skips the waiting rules, for a version the user asks for. `keepAll`
 * drops no older one, which can be the one about to be restored.
 */
export function saveSnapshot(
  documentEditor: DocumentEditorModel,
  options: { force?: boolean; keepAll?: boolean } = {}
): Promise<string | null> {
  const run = snapshotQueue.then(() => writeSnapshot(documentEditor, options))
  snapshotQueue = run.catch(() => {})
  return run
}

async function writeSnapshot(
  documentEditor: DocumentEditorModel,
  { force, keepAll }: { force?: boolean; keepAll?: boolean }
): Promise<string | null> {
  if (!documentEditor?.document || !nodeApi.fsPromises || !nodeApi.path) return null
  const doc = documentEditor.document
  const snapshotRoot = await getSnapshotRoot(documentEditor)
  // Before anything else on the web, where each step below is a request.
  if (!force && !isDesktopPlatform()) {
    const { lastSnapshotAt = 0 } = await readSnapshotState(snapshotRoot)
    if (Date.now() - lastSnapshotAt < WEB_SNAPSHOT_INTERVAL_MS) return null
  }
  await nodeApi.fsPromises.mkdir(snapshotRoot, { recursive: true })
  await removeSnapshotTempFolders(snapshotRoot)
  const sourceRoot = await resolveSnapshotSourceRoot(doc)
  if (!sourceRoot) return null
  // A loose file is not a document folder: its folder is the user's own, and
  // packing it would copy whatever else is in there.
  const isDocumentFolder = await nodeApi.fsPromises.exists(
    nodeApi.path.join(sourceRoot, Utils.MAIN_DOCUMENT_FILE)
  )
  if (!isDocumentFolder) return null

  const state = await readSnapshotState(snapshotRoot)
  const entries = await readSnapshotIndex(snapshotRoot)
  const scan = await scanSnapshotFiles(sourceRoot, state.fileMtimes || {})
  const isRemoved = Object.keys(state.fileMtimes || {}).some((rel) => !(rel in scan.fileMtimes))
  const isUnchanged = scan.changedFiles.length === 0 && !isRemoved
  if (isUnchanged && entries.find((entry) => !entry.textOf)?.complete) return null
  if (!force) {
    if (scan.latestMtime && Date.now() - scan.latestMtime < SNAPSHOT_IDLE_MS) return null
    const pause = (state.lastDurationMs || 0) * AUTOSAVE_COST_FACTOR
    if (state.lastSnapshotAt && Date.now() - state.lastSnapshotAt < pause) return null
  }

  const startedAt = Date.now()
  const timestamp = new Date().toISOString()
  const ext =
    doc.isSecured || doc.extension === Utils.DYNADOC_EXTENSIONS.secured
      ? Utils.DYNADOC_EXTENSIONS.secured
      : Utils.DYNADOC_EXTENSIONS.default
  const snapshotPath = nodeApi.path.join(
    snapshotRoot,
    `${versionName(doc)}-${timestamp.replace(/[:.]/g, '-')}${ext}`
  )
  await packSnapshotFolder(sourceRoot, snapshotPath, doc.isSecured)

  entries.unshift({ path: snapshotPath, createdAt: timestamp, complete: true })
  await writeSnapshotIndex(snapshotRoot, keepAll ? entries : await trimSnapshots(entries))
  await writeSnapshotState(snapshotRoot, {
    lastSnapshotAt: Date.now(),
    lastDurationMs: Date.now() - startedAt,
    fileMtimes: scan.fileMtimes
  })
  if (!isDesktopPlatform() && !doc.isSecured) {
    // Not waited for: a server without file history must not fail the version.
    void window.server?.sync
      ?.record?.({ cachePath: sourceRoot })
      ?.catch((err: unknown) => console.warn('File history was not updated', err))
  }
  return snapshotPath
}

/**
 * Keeps a text of the document that is about to be replaced by another one.
 * Nothing else changes, so it is stored as it is, without packing.
 */
export function saveTextVersion(
  doc: DocumentEditorModel['document'],
  filePath: string,
  html: string
): Promise<void> {
  const run = snapshotQueue.then(async () => {
    const snapshotRoot = await getSnapshotRoot({ document: doc } as DocumentEditorModel)
    const createdAt = new Date().toISOString()
    const name = `${versionName(doc)}-${createdAt.replace(/[:.]/g, '-')}.html`
    const path = nodeApi.path.join(snapshotRoot, name)
    await nodeApi.fsPromises.mkdir(snapshotRoot, { recursive: true })
    await nodeApi.fsPromises.writeFile(path, html, 'utf-8')
    const entries = await readSnapshotIndex(snapshotRoot)
    entries.unshift({ path, createdAt, textOf: filePath })
    await writeSnapshotIndex(snapshotRoot, await trimSnapshots(entries))
  })
  snapshotQueue = run.catch(() => {})
  return run
}

/**
 * On the web a document is a folder on the drive: the server unpacks the
 * version over it. Only the text goes through here for a text version.
 */
async function restoreInFolder(
  documentEditor: DocumentEditorModel,
  entry: SnapshotEntry,
  folder: string
): Promise<void> {
  const doc = documentEditor.document
  const mainFile = nodeApi.path.join(folder, Utils.MAIN_DOCUMENT_FILE)
  const textFile = entry.textOf || mainFile
  if (entry.textOf) {
    const html = await nodeApi.fsPromises.readFile(entry.path, 'utf-8')
    await nodeApi.fsPromises.writeFile(entry.textOf, html, 'utf-8')
  } else {
    const isSecured = nodeApi.path.extname(entry.path) === Utils.DYNADOC_EXTENSIONS.secured
    await window.api.unddocify(entry.path, folder, isSecured)
  }
  await reopenFromFolder(documentEditor, folder, textFile)
}

/** Loads the document again after its files were replaced on the drive. */
async function reopenFromFolder(
  documentEditor: DocumentEditorModel,
  folder: string,
  textFile: string
): Promise<void> {
  const doc = documentEditor.document
  _$_documentEditorsList.closeTab(documentEditor.uuid || doc.uuid || documentEditor.id)
  // The main text stays: a live session needs its history to replace it.
  await forgetLocalText(doc.uuid, folder, await buildCollabDocId(doc, textFile))
  replaceTextFromFile(textFile)
  // A main text opened by its path has itself as parent, which is no folder.
  const parentPath = doc.parentPath === doc.path ? null : doc.parentPath || null
  await EditorCommonUtils.addNewDocumentEditor(doc.path, parentPath)
}

type FileHistoryResult = { ok: boolean; message?: string } | undefined

/**
 * Adds the current text of the document's files to their history (web). The
 * history is not encrypted, so a protected document has none.
 */
export async function recordFileHistory(
  documentEditor: DocumentEditorModel
): Promise<FileHistoryResult> {
  const doc = documentEditor.document
  if (doc.isSecured) return { ok: false, message: 'Protected documents have no file history.' }
  await Utils.flushPendingWrites()
  const cachePath = await resolveSnapshotSourceRoot(doc)
  return window.server?.sync?.record?.({ cachePath })
}

/** Puts one file of the document back as it was, and shows it (web). */
export async function restoreFileVersion(
  documentEditor: DocumentEditorModel,
  version: { uuid: string; path: string; timestamp: string }
): Promise<FileHistoryResult> {
  // The server keeps the current text first: it has to be the last one typed.
  await Utils.flushPendingWrites()
  const result = await window.server?.sync?.rollback?.(version)
  if (!result?.ok) return result
  const folder = await resolveSnapshotSourceRoot(documentEditor.document)
  const isText = /\.html?$/i.test(version.path)
  const mainFile = nodeApi.path.join(folder, Utils.MAIN_DOCUMENT_FILE)
  await reopenFromFolder(documentEditor, folder, isText ? version.path : mainFile)
  return result
}

/**
 * Rebuilds a full document from a version that holds only some of its files.
 *
 * Starts from the document as it is now, then applies the versions up to the
 * chosen one, oldest first: a file the version does not mention had not
 * changed since the last version that has it.
 */
async function completeOldSnapshot(
  documentEditor: DocumentEditorModel,
  snapshotPath: string
): Promise<string> {
  const doc = documentEditor.document
  const snapshotRoot = await getSnapshotRoot(documentEditor)
  const entries = await readSnapshotIndex(snapshotRoot)
  const at = entries.findIndex((entry) => entry.path === snapshotPath)
  const upToChosen = at < 0 ? [{ path: snapshotPath }] : entries.slice(at).reverse()
  const work = nodeApi.path.join(snapshotRoot, `tmp-restore-${Date.now()}`)
  const full = nodeApi.path.join(work, 'document')
  try {
    await nodeApi.fsPromises.mkdir(full, { recursive: true })
    const sourceRoot = await resolveSnapshotSourceRoot(doc)
    if (sourceRoot) await copyFolderFiles(sourceRoot, full)
    for (const [index, entry] of upToChosen.entries()) {
      try {
        const isSecured = nodeApi.path.extname(entry.path) === Utils.DYNADOC_EXTENSIONS.secured
        const part = nodeApi.path.join(work, `part-${index}`)
        await window.api.unddocify(entry.path, part, isSecured)
        await copyFolderFiles(part, full)
      } catch (err) {
        if (entry.path === snapshotPath) throw err
        console.warn('Skipped an older version that could not be read', entry.path, err)
      }
    }
    const parsed = nodeApi.path.parse(snapshotPath)
    const output = nodeApi.path.join(snapshotRoot, `${parsed.name}-full${parsed.ext}`)
    await packSnapshotFolder(full, output, parsed.ext === Utils.DYNADOC_EXTENSIONS.secured)
    if (at >= 0) {
      entries[at] = { ...entries[at], path: output, complete: true }
      await writeSnapshotIndex(snapshotRoot, entries)
      await nodeApi.fsPromises.unlink(snapshotPath).catch(() => {})
    }
    return output
  } finally {
    await nodeApi.fsPromises.rm(work, { recursive: true, force: true }).catch(() => {})
  }
}

export async function listSnapshots(documentEditor: DocumentEditorModel) {
  if (!documentEditor?.document || !nodeApi.fsPromises || !nodeApi.path) {
    return [] as { path: string; createdAt: string; size: number; modTime: string }[]
  }
  const snapshotRoot = await getSnapshotRoot(documentEditor)
  const entries = await readSnapshotIndex(snapshotRoot)
  return Promise.all(
    entries.map(async (entry) => {
      let size = 0
      let modTime = entry.createdAt
      try {
        const stat = await nodeApi.fsPromises.stat(entry.path)
        size = stat.size
        modTime = stat.mtime.toISOString()
      } catch {
        // ignore
      }
      return { ...entry, size, modTime }
    })
  )
}

export async function restoreSnapshot(documentEditor: DocumentEditorModel, snapshotPath: string) {
  if (!documentEditor?.document || !snapshotPath || !nodeApi.fsPromises || !nodeApi.path)
    return false
  const doc = documentEditor.document

  try {
    // First, so that restoring can itself be undone from the same menu. The
    // editors write a second after the last change: finish that before.
    await Utils.flushPendingWrites()
    await saveSnapshot(documentEditor, { force: true, keepAll: true })
    const snapshotRoot = await getSnapshotRoot(documentEditor)
    const entry = (await readSnapshotIndex(snapshotRoot)).find((e) => e.path === snapshotPath)
    if (!(await nodeApi.fsPromises.exists(snapshotPath))) return false
    if (!isDesktopPlatform() && entry) {
      const folder = await resolveSnapshotSourceRoot(doc)
      const mainFile = nodeApi.path.join(folder, Utils.MAIN_DOCUMENT_FILE)
      if (folder && (await nodeApi.fsPromises.exists(mainFile))) {
        await restoreInFolder(documentEditor, entry, folder)
        return true
      }
    }
    if (!entry?.complete) snapshotPath = await completeOldSnapshot(documentEditor, snapshotPath)

    // Only a document file can be replaced by a version. Anything else (a
    // document not saved yet, a loose .html) opens the version beside it.
    const canReplace =
      doc.path &&
      !(doc.cachePath && doc.path.startsWith(doc.cachePath)) &&
      nodeApi.path.extname(doc.path) === nodeApi.path.extname(snapshotPath)
    if (!canReplace) {
      await EditorCommonUtils.addNewDocumentEditor(snapshotPath, doc.parentPath || null)
      return true
    }
    await nodeApi.fsPromises.copyFile(snapshotPath, doc.path)
  } catch (err) {
    console.warn('Failed to restore snapshot', err)
    return false
  }

  _$_documentEditorsList.closeTab(documentEditor.uuid || doc.uuid || documentEditor.id)
  // The editor prefers the text it kept to the one in the file.
  await forgetLocalText(doc.uuid, doc.cachePath)
  await EditorCommonUtils.addNewDocumentEditor(doc.path, doc.parentPath || null)
  return true
}

const reopening = new Map<string, Promise<boolean>>()
const canOpenAgain = (filePath?: string): boolean =>
  Object.values(Utils.DYNADOC_EXTENSIONS).includes(Utils.extensionOf(filePath || ''))

/** Its working copy was deleted, and the file has everything to make it again. */
async function isWorkingCopyLost(doc?: DocumentEditorModel['document']): Promise<boolean> {
  if (!isDesktopPlatform() || !doc?.cachePath || !canOpenAgain(doc.path)) return false
  const { exists } = nodeApi.fsPromises
  const mainFile = nodeApi.path.join(doc.cachePath, Utils.MAIN_DOCUMENT_FILE)
  return !(await exists(mainFile)) && (await exists(doc.path))
}

/**
 * Loads an open document again when its file was replaced from outside (a newer
 * copy received and saved over it). Its tab showed the previous text, which the
 * next save wrote over the new file. Edits that were not saved are kept as a
 * version (see unsavedCacheBackup in the main process).
 */
export function reopenIfReplaced(documentEditor: DocumentEditorModel): Promise<boolean> {
  const doc = documentEditor?.document
  if (!isDesktopPlatform() || !canOpenAgain(doc?.path)) return Promise.resolve(false)
  const pending = reopening.get(doc.path)
  if (pending) return pending

  const run = (async () => {
    const isLost = await isWorkingCopyLost(doc)
    const isPlain = Utils.extensionOf(doc.path) === Utils.DYNADOC_EXTENSIONS.default
    const isReplaced =
      !isLost && isPlain && (await compareArchive(doc.path, doc.cacheDirPath)) === 'changed'
    if (!isLost && !isReplaced) return false
    if (isReplaced) await Utils.flushPendingWrites()
    _$_documentEditorsList.closeTab(documentEditor.uuid || doc.uuid || documentEditor.id)
    await EditorCommonUtils.addNewDocumentEditor(doc.path, doc.parentPath || null)
    if (isReplaced) toast(get(_)('documentReplacedOutside', { values: { name: doc.name } }))
    return true
  })().finally(() => reopening.delete(doc.path))
  reopening.set(doc.path, run)
  return run
}

/** The tabs of the last session are rebuilt without looking at their files. */
export async function reopenReplacedDocuments(): Promise<void> {
  const view = get(_$_currentView)
  const active = _$_documentEditorsList.getActiveSync?.()
  let reopened = false
  const editors = get(_$_documentEditorsList) || []
  for (const { document: doc } of isDesktopPlatform() ? editors : []) {
    if (canOpenAgain(doc?.path) && doc.cachePath) claimFolderIfFree(doc.path, doc.cachePath)
  }
  for (const editor of editors) {
    try {
      reopened = (await reopenIfReplaced(editor)) || reopened
    } catch (err) {
      console.warn('Failed to reopen a replaced document', editor?.document?.path, err)
    }
  }
  if (!reopened) return
  if (active) _$_documentEditorsList.setActive(active.uuid || active.document?.uuid || active.id)
  _$_currentView.set(view)
}

const CLEAN_AFTER_MS = 60_000

/** Frees the working copies that are not needed, once the start is over. */
export function cleanWorkingStorageWhenIdle(): void {
  if (!isDesktopPlatform()) return
  setTimeout(() => {
    const open = (get(_$_documentEditorsList) || []).map((editor) => editor?.document?.cachePath)
    window.api
      .cleanWorkingStorage(open.filter(Boolean))
      .catch((error) => console.warn('Failed to clean the working storage', error))
  }, CLEAN_AFTER_MS)
}

export async function openSnapshotForCompare(snapshotPath: string, parentPath?: string | null) {
  if (!snapshotPath) return false
  await EditorCommonUtils.addNewDocumentEditor(snapshotPath, parentPath || null)
  return true
}

const getLockRootPath = (documentEditor: DocumentEditorModel) => {
  const doc = documentEditor?.document
  if (!doc) return ''
  const isDdoc =
    doc.extension === Utils.DYNADOC_EXTENSIONS.default ||
    doc.extension === Utils.DYNADOC_EXTENSIONS.secured
  if (!isDdoc) return ''
  const isCacheFile =
    (doc.cacheDirPath && doc.path?.startsWith(doc.cacheDirPath)) ||
    (doc.cachePath && doc.path?.startsWith(doc.cachePath))
  if (isCacheFile) return ''
  return doc.isFilePartOfAParentDocument() ? doc.parentPath : doc.path
}

export async function getDocumentLockInfo(documentEditor: DocumentEditorModel) {
  const docPath = getLockRootPath(documentEditor)
  if (!docPath) return null
  const lockPath = `${docPath}${Utils.LOCK_FILE_EXTENSION}`
  if (!(await nodeApi.fsPromises?.exists?.(lockPath))) return null
  try {
    const raw = await nodeApi.fsPromises.readFile(lockPath, 'utf-8')
    const data = JSON.parse(raw)
    return data
  } catch {
    return { sessionId: 'unknown' }
  }
}

export function startAutosave(
  documentEditor: DocumentEditorModel,
  intervalMs = AUTOSAVE_INTERVAL_MS
) {
  if (!documentEditor?.document || !nodeApi.fsPromises || !nodeApi.path) return
  const key = documentEditor.document.uuid || documentEditor.uuid || documentEditor.id
  if (!key) return
  if (autosaveTimers.has(key)) return
  const docPath = getLockRootPath(documentEditor)
  if (docPath) {
    const lockPath = `${docPath}${Utils.LOCK_FILE_EXTENSION}`
    void nodeApi.fsPromises
      .writeFile(lockPath, JSON.stringify({ sessionId, openedAt: new Date().toISOString() }))
      .catch(() => {
        // ignore lock write failures
      })
  }
  const timer = window.setInterval(() => {
    saveSnapshot(documentEditor).catch((err) => console.warn('Autosave failed', err))
  }, intervalMs)
  autosaveTimers.set(key, timer)
}

export function stopAutosave(documentEditor: DocumentEditorModel) {
  if (!documentEditor?.document || !nodeApi.fsPromises || !nodeApi.path) return
  const key = documentEditor.document.uuid || documentEditor.uuid || documentEditor.id
  if (!key) return
  const timer = autosaveTimers.get(key)
  if (timer) {
    window.clearInterval(timer)
    autosaveTimers.delete(key)
  }
  const docPath = getLockRootPath(documentEditor)
  if (docPath) {
    const lockPath = `${docPath}${Utils.LOCK_FILE_EXTENSION}`
    void (async () => {
      try {
        const info = await getDocumentLockInfo(documentEditor)
        if (info?.sessionId === sessionId && (await nodeApi.fsPromises.exists(lockPath))) {
          await nodeApi.fsPromises.unlink(lockPath)
        }
      } catch {
        // ignore
      }
    })()
  }
}
