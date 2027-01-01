import { convertDocumentMultipart, RpcError } from './rpc'
import { webNode } from './node'
import Utils from '../../../utils/Utils'
import { addressOf } from '../../../utils/fileAddress'
import { picturesAsFiles } from '../../../services/conversion/importedPictures'

type ConvertedFile = { path: string; data: string }
export type OfficeAnswer =
  { ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false; reason: string; message: string }
type Conversion = { file: Blob; fileName: string; kind: string; outputPath: string }

const toBytes = (base64: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))

/** Converts to a page and its images, written in `outputPath`, a folder. */
export async function convertIntoFolder(conversion: Conversion): Promise<string> {
  const { data, files } = await convertDocumentMultipart<string, ConvertedFile>(conversion)
  // An older server keeps the files in a folder of its own, which the document
  // would not find: better to say so than to open an empty one.
  if (!files) throw new Error('This server has to be updated to import this type of file.')

  const folder = conversion.outputPath
  const paths = new Set(files.map((file) => file.path))
  // The page last: without it, a folder is not a document.
  for (const file of files.filter(({ path }) => path !== data)) {
    const target = webNode.path.join(folder, file.path)
    await webNode.fsPromises.mkdir(webNode.path.dirname(target), { recursive: true })
    await webNode.fsPromises.writeFile(target, toBytes(file.data))
  }
  const page = files.find(({ path }) => path === data)
  if (!page) throw new Error('The converted page is missing.')
  const main = webNode.path.join(folder, Utils.MAIN_DOCUMENT_FILE)
  const html = new TextDecoder().decode(toBytes(page.data))
  await webNode.fsPromises.writeFile(main, picturesAsFiles(html, folder, paths), 'utf-8')
  return main
}

/** Converts to one file, answered as an address the browser can download. */
export async function convertToDownload(conversion: Conversion): Promise<string> {
  const { data, files } = await convertDocumentMultipart<string, ConvertedFile>(conversion)
  const file = files?.find(({ path }) => path === data)
  // An older server answers the path of a public copy.
  if (!file) return data
  return addressOf(new Blob([toBytes(file.data)]))
}

/** A Word or PowerPoint file to its OpenDocument equivalent, or back. */
export async function convertOfficeOnServer(
  kind: string,
  bytes: Uint8Array<ArrayBuffer>
): Promise<OfficeAnswer> {
  const refused = (reason: string, message = ''): OfficeAnswer => ({ ok: false, reason, message })
  try {
    const { data, files } = await convertDocumentMultipart<string, ConvertedFile>({
      file: new Blob([bytes]),
      fileName: `document.${kind.split('-to-')[0]}`,
      kind
    })
    const file = files?.find(({ path }) => path === data)
    return file ? { ok: true, bytes: toBytes(file.data) } : refused('outdated')
  } catch (error) {
    if (error instanceof TypeError) return refused('offline')
    const message = (error as Error).message
    if (error instanceof RpcError && [401, 403].includes(error.status)) return refused('sign-in')
    return refused(/unsupported conversion kind/i.test(message) ? 'outdated' : 'failed', message)
  }
}
