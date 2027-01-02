/** A pasted picture is a file of the document, as one that is inserted. */
import { DocumentModel } from '../../models/Document'
import { nodeApi } from '../../utils/shims/node'
import { generateUniqueNameAsync } from '../../utils/documentFileUtils'
import EditorHelpers from '../../utils/EditorHelpers'

/** Keeps the picture with the document, and says where. */
export async function keepPicture(file: File): Promise<string> {
  const folder = DocumentModel.getActiveDocument()?.getAsset(DocumentModel.AssetType.IMG)
  if (!folder) throw new Error('There is no open document for the picture')
  await nodeApi.fsPromises.mkdir(folder, { recursive: true })
  const extension = nodeApi.path.extname(file.name) || '.png'
  const name = await generateUniqueNameAsync({
    baseName: file.name.slice(0, -extension.length) || 'picture',
    parentDir: folder,
    extension
  })
  const path = nodeApi.path.join(folder, name)
  await EditorHelpers.writeBinaryFileEnsuringDirAsync(
    path,
    new Uint8Array(await file.arrayBuffer())
  )
  return path
}
