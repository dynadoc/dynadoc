import { randomBytes } from 'crypto'
import fsp from 'fs/promises'
import path from 'path'
import { HISTORY_FOLDER, STATE_FOLDER } from '../documentFormat/format'
import { packDocument } from '../documentFormat/pack'
import { openDocument, type OpenedDocument } from '../documentFormat/read'
import { stampOf, writeState, type WorkingState } from '../documentFormat/state'
import {
  rememberUnpacked,
  unpackDocument,
  unpackFolder,
  type UnpackLimits
} from '../documentFormat/unpack'

/** So that a small file cannot fill the disk. */
export const DOCUMENT_UNPACK_LIMITS: UnpackLimits = {
  maxEntries: 200_000,
  maxTotalBytes: 20 * 1024 * 1024 * 1024,
  maxRatio: 200,
  ratioFloorBytes: 100 * 1024 * 1024
}

export type UnpackOptions = {
  limits?: UnpackLimits
  /**
   * Called before a folder that already holds this document is brought in line
   * with the archive, when its content differs from it. Throwing stops the
   * unpacking and leaves the folder as it was.
   */
  onBeforeReplace?: (folder: string) => Promise<void>
}

/** Never part of a document: repositories and system files. */
const PRIVATE_NAMES = new Set([
  '.git',
  '.svn',
  '.hg',
  '.ds_store',
  'thumbs.db',
  'desktop.ini',
  STATE_FOLDER
])
/** How the document was shared with this user. Can hold the link's password. */
const SHARE_META_FILE = 'share.meta.json'
const INFO_FILE = 'index.info.json'

/** Already compressed: deflating these again costs seconds and saves nothing. */
const COMPRESSED_EXTENSIONS = new Set(
  (
    '.png .jpg .jpeg .gif .webp .avif .heic .mp4 .m4v .mov .webm .mkv .mp3 .m4a .aac .ogg .opus ' +
    '.zip .gz .7z .rar .docx .xlsx .pptx .odt .ods .odp .woff .woff2 .xddoc .sddoc'
  ).split(' ')
)

/** The `.<uuid>` file the application drops in a document's folder. */
const DOCUMENT_MARKER = /^\.[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
/** Histories and unfinished writes of the application. */
const APPLICATION_FILE =
  /^\.(history|ddoc-history|dynadoc-shadow|.*\.[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i

export type PackOptions = {
  /** The program and its version, noted in the file. */
  savedBy?: string
}

function isNotDocumentContent(name: string): boolean {
  if (PRIVATE_NAMES.has(name.toLowerCase()) || name === SHARE_META_FILE) return true
  return DOCUMENT_MARKER.test(name) || APPLICATION_FILE.test(name)
}

const temporaryBeside = (target: string, kind: string): string =>
  path.join(path.dirname(target), `.${process.pid}-${randomBytes(6).toString('hex')}.${kind}`)

export default class Utils {
  static DDOC_EXTENSIONS = {
    default: '.xddoc',
    secured: '.sddoc'
  }

  static MAIN_DOCUMENT_FILE = 'index.html'

  static async ddocify(
    _pipelineStream: unknown,
    folderPath: string,
    outputFile: string,
    shouldSecured?: boolean,
    options: PackOptions = {}
  ): Promise<string> {
    let finalOutput = outputFile
    const ext = path.extname(outputFile).toLowerCase()
    if (ext !== this.DDOC_EXTENSIONS.default && ext !== this.DDOC_EXTENSIONS.secured) {
      finalOutput =
        outputFile + (shouldSecured ? this.DDOC_EXTENSIONS.secured : this.DDOC_EXTENSIONS.default)
    }

    const stats = await fsp.stat(folderPath)
    let sourcePath = folderPath
    if (stats.isFile()) {
      const baseName = path.basename(folderPath, path.extname(folderPath))
      const parentDir = path.dirname(folderPath)
      const tempDir = path.join(parentDir, baseName)
      await fsp.mkdir(tempDir, { recursive: true })
      const destFile = path.join(tempDir, this.MAIN_DOCUMENT_FILE)
      try {
        await fsp.access(destFile)
      } catch {
        await fsp.copyFile(folderPath, destFile)
      }
      sourcePath = tempDir
    }

    // Write next to the target, then rename over it. A save interrupted half
    // way (a crash, a full disk, a source file that vanished) used to leave a
    // truncated archive in place of the user's document; now the document on
    // disk is either the previous version or the new one, never half of each.
    // The temporary file lives in the target's own directory so the final
    // rename stays on one filesystem, and it is written by this process only:
    // the renderer never sees or names it.
    const resolvedFinal = path.resolve(finalOutput)
    // Its name does not repeat the document's, which may be as long as a name can be.
    const partial = temporaryBeside(resolvedFinal, 'partial')
    try {
      await this.assertReplaceable(resolvedFinal)
      await fsp.mkdir(path.dirname(resolvedFinal), { recursive: true })
      await this.pack(sourcePath, partial, resolvedFinal, options)
    } catch (error) {
      await fsp.rm(partial, { force: true }).catch(() => {})
      throw error
    }
    return finalOutput
  }

  /** Saving over a file this version cannot read would lose what is in it. */
  private static async assertReplaceable(filePath: string): Promise<void> {
    try {
      await (await openDocument(filePath)).zip.close()
    } catch (error) {
      if (/^DOCUMENT_TOO_NEW/.test((error as Error).message)) throw error
    }
  }

  private static async pack(
    folder: string,
    partial: string,
    target: string,
    { savedBy }: PackOptions
  ): Promise<void> {
    const state = await packDocument(folder, partial, target, {
      isExcluded: isNotDocumentContent,
      isCompressed: (extension) => COMPRESSED_EXTENSIONS.has(extension),
      savedBy
    })
    await fsp.rename(partial, target)
    // A folder of the user's own that is only being packed is left as it is.
    const names = await fsp.readdir(folder)
    const isWorkingCopy = names.some(
      (name) => name === STATE_FOLDER || name === INFO_FILE || DOCUMENT_MARKER.test(name)
    )
    if (!isWorkingCopy) return
    state.archiveStamp = await stampOf(target)
    await writeState(folder, state).catch((error) => {
      // The document is saved. The next save compresses everything again.
      console.warn('The state of the working copy was not written', error)
    })
  }

  /**
   * Unpacks a document into `outputDir` and makes that folder match it.
   *
   * The archive is read into a neighbouring folder first, so a damaged or
   * refused file leaves `outputDir` untouched. Files the document no longer
   * has are then removed: unpacking over the old folder brought them back,
   * and the next save packed them again.
   *
   * A `.zip` is the folder of a shared link, not a document.
   */
  static async unddocify(
    _pipelineStream: unknown,
    inputFile: string,
    outputDir: string,
    _isSecured?: boolean,
    options: UnpackOptions = {}
  ): Promise<string> {
    const destDir = path.resolve(outputDir)
    const staging = temporaryBeside(destDir, 'unpack')
    const archive = path.resolve(inputFile)
    const limits = options.limits ?? DOCUMENT_UNPACK_LIMITS
    let document: OpenedDocument | null = null
    let state: WorkingState | null = null
    try {
      if (path.extname(archive).toLowerCase() === '.zip') {
        await unpackFolder(archive, staging, limits)
      } else {
        document = await openDocument(archive)
        state = await unpackDocument(document, staging, destDir, limits)
      }
      if (!(await this.takesEmptyPlace(staging, destDir))) {
        if (options.onBeforeReplace && (await this.hasOtherContent(destDir, staging))) {
          await options.onBeforeReplace(destDir)
        }
        await this.matchFolder(staging, destDir, archive)
      }
      if (document && state) await rememberUnpacked(document, destDir, state)
      return destDir
    } finally {
      await document?.zip.close()
      await fsp.rm(staging, { recursive: true, force: true }).catch(() => {})
    }
  }

  /** The usual case, a document opened for the first time: all of it at once. */
  private static async takesEmptyPlace(staging: string, dest: string): Promise<boolean> {
    try {
      // Fails, and removes nothing, when there is something in it.
      await fsp.rmdir(dest)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return false
    }
    await fsp.rename(staging, dest)
    return true
  }

  /** Whether `current` holds document content that `next` does not. */
  private static async hasOtherContent(current: string, next: string): Promise<boolean> {
    for (const item of await fsp.readdir(current, { withFileTypes: true })) {
      const { name } = item
      // Rewritten by the application itself each time a document is opened.
      if (name.startsWith('.') || name === SHARE_META_FILE) continue
      if (/\.(info|config)\.json$/i.test(name)) continue
      const currentPath = path.join(current, name)
      const nextPath = path.join(next, name)
      if (item.isDirectory()) {
        if (await this.holdsAnotherDocument(currentPath)) continue
        if (await this.hasOtherContent(currentPath, nextPath)) return true
      } else if (item.isFile()) {
        const [a, b] = await Promise.all([
          fsp.stat(currentPath),
          fsp.stat(nextPath).catch(() => null)
        ])
        if (!b || a.size !== b.size) return true
        const [x, y] = await Promise.all([fsp.readFile(currentPath), fsp.readFile(nextPath)])
        if (!x.equals(y)) return true
      }
    }
    return false
  }

  /** Moves the content of `source` into `dest` and removes what is left over. */
  private static async matchFolder(
    source: string,
    dest: string,
    archive: string,
    root = dest
  ): Promise<void> {
    const wanted = await fsp.readdir(source, { withFileTypes: true })
    for (const item of wanted) {
      const from = path.join(source, item.name)
      const to = path.join(dest, item.name)
      const existing = await fsp.lstat(to).catch(() => null)
      if (existing && existing.isDirectory() !== item.isDirectory()) {
        await fsp.rm(to, { recursive: true, force: true })
      }
      if (item.isDirectory()) {
        await fsp.mkdir(to, { recursive: true })
        await this.matchFolder(from, to, archive, root)
      } else {
        await fsp.rename(from, to)
      }
    }

    // Compared without case: on a case-insensitive disk "Notes" and "notes"
    // are one file, and it has just been written.
    // Versions kept since the last save are not in the file yet.
    if (path.relative(root, dest).split(path.sep)[0] === HISTORY_FOLDER) return
    const names = new Set(wanted.map((item) => item.name.toLowerCase()))
    for (const item of await fsp.readdir(dest, { withFileTypes: true })) {
      const { name } = item
      const full = path.join(dest, name)
      // Kept: the document's identity, how it was shared, histories, and the
      // archive itself when it was downloaded into this very folder.
      if (names.has(name.toLowerCase()) || full === archive) continue
      if (name.startsWith('.') || name === SHARE_META_FILE || name === INFO_FILE) continue
      // The cache mirrors the disk, so "Reports/May.xddoc" unpacks inside the
      // folder of "Reports.xddoc". That folder is another document.
      if (item.isDirectory() && (await this.holdsAnotherDocument(full))) continue
      await fsp.rm(full, { recursive: true, force: true })
    }
  }

  private static async holdsAnotherDocument(folder: string): Promise<boolean> {
    for (const item of await fsp.readdir(folder, { withFileTypes: true })) {
      if (item.isFile() && DOCUMENT_MARKER.test(item.name)) return true
      if (item.isDirectory() && (await this.holdsAnotherDocument(path.join(folder, item.name)))) {
        return true
      }
    }
    return false
  }
}
