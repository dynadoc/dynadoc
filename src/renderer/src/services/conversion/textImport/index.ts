import { unzipSync } from 'fflate'
import { checkZipLimits } from '../../../extensions/tiptap/CustomSlideExtension/utils/zipLimits'
import { nodeApi } from '../../../utils/shims/node'
import { queueFileWrite } from '../../../utils/fileWriteQueue'
import { readDocx } from './docx'
import { readOdt } from './odt'
import type { ImportedPage } from './html'

const MB = 1024 * 1024
const LIMITS = { maxTotalBytes: 500 * MB, maxEntryBytes: 200 * MB, maxEntries: 10_000 }
const READERS = { docx: readDocx, odt: readOdt }

/**
 * Makes `folder` a document with the text of a Word or OpenDocument file: the
 * page, and its pictures in assets/img. Nothing is written when it cannot be read.
 */
export async function importTextFile(
  filePath: string,
  folder: string,
  type: keyof typeof READERS
): Promise<{ htmlPath: string; page: ImportedPage }> {
  const { fsPromises, path } = nodeApi
  const bytes = new Uint8Array(await fsPromises.readFile(filePath))
  // An old .doc, or a file with a password, is not a ZIP.
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b)
    throw new Error(
      'The file is damaged, protected by a password, or of another type than its name says.'
    )
  if (checkZipLimits(bytes, LIMITS))
    throw new Error('The file is damaged or too large to be imported.')
  const imageFolder = path.join(folder, 'assets', 'img')
  const { html, images, page } = READERS[type](unzipSync(bytes), `${imageFolder}/`)
  await fsPromises.mkdir(images.length ? imageFolder : folder, { recursive: true })
  for (const { name, bytes: image } of images) {
    await fsPromises.writeFile(path.join(imageFolder, name), image)
  }
  const htmlPath = path.join(folder, 'index.html')
  await queueFileWrite(htmlPath, () => fsPromises.writeFile(htmlPath, html, 'utf-8'))
  return { htmlPath, page }
}
