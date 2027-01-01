/** The clipboard of the computer, in the desktop app and in a browser. */
import type { ClipboardContent } from './clipboardData'

export class ClipboardRefused extends Error {}

/** The app does not let a page fetch a `data:` address. */
function blobOf(address: string): Blob {
  const [head, data] = address.split(',', 2)
  const bytes = Uint8Array.from(atob(data ?? ''), (letter) => letter.charCodeAt(0))
  return new Blob([bytes], { type: /^data:([^;]+)/.exec(head)?.[1] ?? 'image/png' })
}

const fileOf = (source: string | Blob): File => {
  const blob = typeof source === 'string' ? blobOf(source) : source
  const type = blob.type || 'image/png'
  return new File([blob], `picture.${type.split('/')[1]?.split('+')[0] || 'png'}`, { type })
}

/** Everything that was copied. A browser may ask first, and may refuse. */
export async function readClipboard(): Promise<ClipboardContent> {
  const own = window.api?.clipboard
  if (own?.readHTML) {
    const picture = own.readImageDataUrl?.()
    return {
      text: own.readText?.() || '',
      html: own.readHTML() || '',
      files: picture ? [fileOf(picture)] : []
    }
  }
  const content: ClipboardContent = { files: [] }
  try {
    if (!navigator.clipboard?.read) {
      if (!navigator.clipboard?.readText) throw new Error('This browser cannot read the clipboard')
      return { text: await navigator.clipboard.readText() }
    }
    for (const item of await navigator.clipboard.read()) {
      const read = async (type: string): Promise<string> => (await item.getType(type)).text()
      if (item.types.includes('text/html')) content.html ||= await read('text/html')
      if (item.types.includes('text/plain')) content.text ||= await read('text/plain')
      const picture = item.types.find((type) => type.startsWith('image/'))
      if (picture) content.files?.push(fileOf(await item.getType(picture)))
    }
  } catch (error) {
    throw new ClipboardRefused(String(error))
  }
  return content
}
