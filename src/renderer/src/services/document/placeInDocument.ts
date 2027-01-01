import Platform from '../../libs/platform'
import { _$_documentEditorsList } from '../../stores/editor.store'
import { fileOfFolder } from '../../utils/localTextState'
import { nodeApi } from '../../utils/shims/node'
import Utils from '../../utils/Utils'
import { isInside, placeOfFile, type DocumentPlace } from './documentFiles'

/** Folders above a file that are looked at: nobody nests a document deeper. */
const MAX_LEVELS = 8

/** These open as documents of their own, even from inside another one. */
const isDocumentOfItsOwn = (path: string): boolean => {
  const extension = nodeApi.path.extname(path).toLowerCase()
  return [
    ...Object.values(Utils.DYNADOC_EXTENSIONS),
    ...Utils.TEXT_EXTENSIONS,
    ...Utils.PRESENTATION_EXTENSIONS
  ].includes(extension)
}

/**
 * The document the file at `path` is inside, or null when it stands alone. An
 * open tab knows it; after that, the folders above the file do: the one with
 * an `index.html` and its settings is a document.
 */
export async function placeInDocument(path: string): Promise<DocumentPlace | null> {
  if (!path || isDocumentOfItsOwn(path)) return null
  const known = placeOfFile(_$_documentEditorsList.getList(), path)
  if (known) return known

  const { dirname, join, basename } = nodeApi.path
  if (basename(path) === Utils.MAIN_DOCUMENT_FILE) return null
  const isDesktop = Platform.isDesktopPlatform
  const appCache = isDesktop ? (await window.api.getCacheDir()) || '' : ''
  // Elsewhere on the disk, a page beside an `index.html` is just a page.
  if (isDesktop && !isInside(appCache, path)) return null

  const exists = (file: string): Promise<boolean> =>
    nodeApi.fsPromises.exists(file).catch(() => false)
  let folder = dirname(path)
  for (let level = 0; level < MAX_LEVELS && folder && folder !== appCache; level += 1) {
    const mainFile = join(folder, Utils.MAIN_DOCUMENT_FILE)
    const settings = `${Utils.MAIN_DOCUMENT_FILE_NAME}.${Utils.DOCUMENT_CONFIG_FILE}`
    if ((await exists(mainFile)) && (await exists(join(folder, settings)))) {
      return {
        cachePath: folder,
        cacheDirPath: isDesktop ? dirname(folder) : folder,
        parentPath: (isDesktop && fileOfFolder(folder)) || mainFile
      }
    }
    const above = dirname(folder)
    if (above === folder || above === '.') break
    folder = above
  }
  return null
}
