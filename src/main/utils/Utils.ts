import fs from 'fs'
import fsp from 'fs/promises'
import path from 'path'
import { ZipFile } from 'yazl'
import * as yauzl from 'yauzl'
import { pipeline as pipelineCb } from 'stream'
import { promisify } from 'util'
import { STATE_FOLDER } from '../documentFormat/format'
import { packDocument } from '../documentFormat/pack'
import { openDocument, type OpenedDocument } from '../documentFormat/read'
import { readState, stampOf, writeState } from '../documentFormat/state'
import { rememberUnpacked, unpackDocument, unpackedBytes } from '../documentFormat/unpack'

const pipeline = promisify(pipelineCb)

/** Limits for unpacking a document, so a small file cannot fill the disk. */
export type UnpackLimits = {
  maxEntries: number
  /** Total uncompressed bytes. */
  maxTotalBytes: number
  /** Uncompressed size over archive size, applied above `ratioFloorBytes`. */
  maxRatio: number
  ratioFloorBytes: number
}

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
  /** Use format 2 for a new file, and convert one of the first format. */
  useNewFormat?: boolean
  savedBy?: string
}

function isNotDocumentContent(name: string): boolean {
  if (PRIVATE_NAMES.has(name.toLowerCase()) || name === SHARE_META_FILE) return true
  return DOCUMENT_MARKER.test(name) || APPLICATION_FILE.test(name)
}

export default class Utils {
  static DDOC_EXTENSIONS = {
    default: '.xddoc',
    secured: '.sddoc'
  }

  static MAIN_DOCUMENT_FILE = 'index.html'

  static async ddocify(
    _pipelineStream: typeof pipeline,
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
    const partial = `${resolvedFinal}.${process.pid}-${Date.now().toString(36)}.partial`
    try {
      const current = await this.formatOf(resolvedFinal)
      const isNew = current === 2 || Boolean(await readState(sourcePath))
      if (isNew || options.useNewFormat) {
        await this.packNewFormat(sourcePath, partial, resolvedFinal, options, current === 1)
      } else {
        await this.zipDirectory(sourcePath, partial, [resolvedFinal])
        await fsp.rename(partial, resolvedFinal)
      }
    } catch (error) {
      await fsp.rm(partial, { force: true }).catch(() => {})
      throw error
    }
    return finalOutput
  }

  /** 0 when there is no document at this path yet, or not one that can be read. */
  private static async formatOf(filePath: string): Promise<0 | 1 | 2> {
    const { size } = await fsp.stat(filePath).catch(() => ({ size: 0 }))
    if (!size) return 0
    try {
      const document = await openDocument(filePath)
      await document?.zip.close()
      return document ? 2 : 1
    } catch (error) {
      // Saving over a file this version cannot read would lose what is in it.
      if (/^DOCUMENT_TOO_NEW/.test((error as Error).message)) throw error
      return 0
    }
  }

  private static async packNewFormat(
    folder: string,
    partial: string,
    target: string,
    { savedBy }: PackOptions,
    isConversion: boolean
  ): Promise<void> {
    const state = await packDocument(folder, partial, target, {
      isExcluded: isNotDocumentContent,
      isCompressed: (extension) => COMPRESSED_EXTENSIONS.has(extension),
      savedBy
    })
    if (isConversion) await this.keepOriginal(target)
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

  /** The file as it was before its first save in the new format. */
  private static async keepOriginal(target: string): Promise<void> {
    const { dir, name, ext } = path.parse(target)
    const backup = path.join(dir, `${name}.v1-backup${ext}`)
    await fsp.copyFile(target, backup, fs.constants.COPYFILE_EXCL).catch((error) => {
      if (error.code !== 'EEXIST') throw error
    })
  }

  /**
   * Unpacks a document into `outputDir` and makes that folder match it.
   *
   * The archive is read into a neighbouring folder first, so a damaged or
   * refused file leaves `outputDir` untouched. Files the document no longer
   * has are then removed: unpacking over the old folder brought them back,
   * and the next save packed them again.
   */
  static async unddocify(
    _pipelineStream: typeof pipeline,
    inputFile: string,
    outputDir: string,
    _isSecured?: boolean,
    options: UnpackOptions = {}
  ): Promise<string> {
    const destDir = path.resolve(outputDir)
    const staging = `${destDir}.${process.pid}-${Date.now().toString(36)}.unpack`
    let document: OpenedDocument | null = null
    try {
      document = await openDocument(inputFile)
      if (document) {
        const limits = options.limits ?? DOCUMENT_UNPACK_LIMITS
        this.assertWithinLimits(document, limits)
        const archive = path.resolve(inputFile)
        const state = await unpackDocument(document, archive, staging, destDir)
        await fsp.mkdir(destDir, { recursive: true })
        if (options.onBeforeReplace && (await this.hasOtherContent(destDir, staging))) {
          await options.onBeforeReplace(destDir)
        }
        await this.matchFolder(staging, destDir, archive)
        await rememberUnpacked(document, destDir, state)
        return destDir
      }
      const { topLevelEntries, topLevelFiles } = await this.unzipToDir(
        inputFile,
        staging,
        options.limits ?? DOCUMENT_UNPACK_LIMITS
      )
      await fsp.mkdir(destDir, { recursive: true })
      if (options.onBeforeReplace && (await this.hasOtherContent(destDir, staging))) {
        await options.onBeforeReplace(destDir)
      }
      await this.matchFolder(staging, destDir, path.resolve(inputFile))
      // What the folder remembered was about another file.
      await fsp.rm(path.join(destDir, STATE_FOLDER), { recursive: true, force: true })
      return this.resolveExtractedRoot(destDir, topLevelEntries, topLevelFiles)
    } finally {
      await document?.zip.close()
      await fsp.rm(staging, { recursive: true, force: true }).catch(() => {})
    }
  }

  private static assertWithinLimits(document: OpenedDocument, limits: UnpackLimits): void {
    if (Math.max(document.zip.entries.size, document.items.size) > limits.maxEntries) {
      throw new Error('This document has too many files to be opened safely.')
    }
    const total = unpackedBytes(document)
    const isTooLarge = total > limits.maxTotalBytes
    const isBomb = total > limits.ratioFloorBytes && total > document.zip.bytes * limits.maxRatio
    if (isTooLarge || isBomb) {
      throw new Error('This document is too large to be opened safely once unpacked.')
    }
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
  private static async matchFolder(source: string, dest: string, archive: string): Promise<void> {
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
        await this.matchFolder(from, to, archive)
      } else {
        await fsp.rename(from, to)
      }
    }

    // Compared without case: on a case-insensitive disk "Notes" and "notes"
    // are one file, and it has just been written.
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

  private static resolveExtractedRoot(
    destDir: string,
    topLevelEntries: Set<string>,
    topLevelFiles: Set<string>
  ) {
    if (topLevelEntries.size === 1 && topLevelFiles.size === 0) {
      return path.join(destDir, Array.from(topLevelEntries)[0])
    }
    return destDir
  }

  private static async zipDirectory(
    sourceDir: string,
    outputFile: string,
    alsoExclude: readonly string[] = []
  ) {
    const resolvedOutputFile = path.resolve(outputFile)
    const excluded = new Set([resolvedOutputFile, ...alsoExclude.map((p) => path.resolve(p))])
    await fsp.mkdir(path.dirname(resolvedOutputFile), { recursive: true })
    const zipfile = new ZipFile()
    const out = fs.createWriteStream(resolvedOutputFile)

    const done = new Promise<void>((resolve, reject) => {
      const fail = (error: Error): void => {
        out.destroy()
        reject(error)
      }
      out.on('close', () => resolve())
      out.on('error', fail)
      zipfile.outputStream.on('error', fail)
      // yazl reports a file it cannot read on the ZipFile itself. Unheard,
      // that was an uncaught exception in the main process (an error dialog)
      // and a save that never returned.
      zipfile.on('error', fail)
    })

    zipfile.outputStream.pipe(out)

    const addFolder = async (currentPath: string, basePath = ''): Promise<void> => {
      const items = await fsp.readdir(currentPath, { withFileTypes: true })
      for (const item of items) {
        const fullPath = path.join(currentPath, item.name)
        const relPath = path.join(basePath, item.name)

        // Skip the output file if it's inside the source directory
        if (excluded.has(path.resolve(fullPath))) {
          continue
        }
        if (PRIVATE_NAMES.has(item.name.toLowerCase())) continue
        if (item.name === SHARE_META_FILE) continue

        if (item.isDirectory()) {
          await addFolder(fullPath, relPath)
        } else if (item.isFile()) {
          // Streamed without a declared size. addFile() records the size at
          // stat time and fails the whole archive when the file changes before
          // it is read, which is what an editor writing its debounced content
          // during a save did.
          const stats = await fsp.stat(fullPath)
          const compress = !COMPRESSED_EXTENSIONS.has(path.extname(item.name).toLowerCase())
          const options = { mtime: stats.mtime, mode: stats.mode, compress }
          zipfile.addReadStreamLazy(relPath, options, (cb) => {
            const stream = fs.createReadStream(fullPath)
            stream.on('error', (error) => zipfile.emit('error', error))
            cb(null, stream)
          })
        }
      }
    }

    await addFolder(sourceDir)
    zipfile.end()
    await done
  }

  private static async unzipToDir(
    zipPath: string,
    destDir: string,
    limits: UnpackLimits
  ): Promise<{ topLevelEntries: Set<string>; topLevelFiles: Set<string> }> {
    const archiveBytes = (await fsp.stat(zipPath)).size
    await fsp.mkdir(destDir, { recursive: true })
    const topLevelEntries = new Set<string>()
    const topLevelFiles = new Set<string>()
    const seen = new Set<string>()
    let totalBytes = 0

    await new Promise<void>((resolve, reject) => {
      yauzl.open(zipPath, { lazyEntries: true }, (err, zip) => {
        if (err || !zip) return reject(err || new Error('Unable to open archive'))
        const refuse = (message: string): void => {
          zip.close()
          reject(new Error(message))
        }
        if (zip.entryCount > limits.maxEntries) {
          return refuse('This document has too many files to be opened safely.')
        }
        zip.readEntry()
        zip.on('entry', (entry) => {
          const fileName = entry.fileName
          const normalizedName = fileName.replace(/\\/g, '/').replace(/^\/+/, '')
          if (seen.has(normalizedName)) {
            return refuse(`This document lists the same file twice: ${normalizedName}`)
          }
          seen.add(normalizedName)
          // Declared sizes are enough: yauzl fails an entry whose real size
          // differs from the declared one.
          totalBytes += entry.uncompressedSize
          if (
            totalBytes > limits.maxTotalBytes ||
            (totalBytes > limits.ratioFloorBytes && totalBytes > archiveBytes * limits.maxRatio)
          ) {
            return refuse('This document is too large to be opened safely once unpacked.')
          }
          const [firstSegment] = normalizedName.split('/').filter(Boolean)
          if (firstSegment) {
            topLevelEntries.add(firstSegment)
            if (!normalizedName.includes('/')) {
              topLevelFiles.add(firstSegment)
            }
          }
          const destPath = path.join(destDir, fileName)
          if (/\/$/.test(fileName)) {
            fsp
              .mkdir(destPath, { recursive: true })
              .then(() => zip.readEntry())
              .catch(reject)
            return
          }
          fsp
            .mkdir(path.dirname(destPath), { recursive: true })
            .then(() => {
              zip.openReadStream(entry, (err2, readStream) => {
                if (err2 || !readStream) return reject(err2 || new Error('Missing stream'))
                const writeStream = fs.createWriteStream(destPath)
                pipeline(readStream, writeStream)
                  .then(() => zip.readEntry())
                  .catch(reject)
              })
            })
            .catch(reject)
        })
        zip.on('end', () => resolve())
        zip.on('error', reject)
      })
    })

    return { topLevelEntries, topLevelFiles }
  }
}
