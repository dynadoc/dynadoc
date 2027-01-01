import type { Readable } from 'stream'
import * as yauzl from 'yauzl'

/** What a scan needs of a packed document (.xddoc), without unpacking it. */
export type PackedDocument = { html: string; vars: string }

const MAX_ENTRY_BYTES = 10 * 1024 * 1024

async function readText(stream: Readable): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf-8')
}

/**
 * Reads index.html and vars.json at the root of the archive, or in its only
 * folder: a document is packed either way. An archive without index.html, or
 * with one too large to scan, is refused.
 */
export function readPackedDocument(filePath: string): Promise<PackedDocument> {
  return new Promise((resolve, reject) => {
    // yauzl checks each entry against the size it declares while it inflates.
    yauzl.open(filePath, { lazyEntries: true, autoClose: false }, (openError, zip) => {
      if (openError || !zip) return reject(openError ?? new Error('Unable to open the archive'))
      const found = new Map<string, { depth: number; entry: yauzl.Entry }>()
      const fail = (error: unknown): void => {
        zip.close()
        reject(error)
      }
      const read = (name: string): Promise<string> => {
        const entry = found.get(name)?.entry
        if (!entry) return Promise.resolve('')
        return new Promise((done, failed) => {
          zip.openReadStream(entry, (error, stream) => {
            if (error || !stream) return failed(error ?? new Error('Unable to read the archive'))
            readText(stream).then(done, failed)
          })
        })
      }
      zip.on('error', fail)
      zip.on('entry', (entry: yauzl.Entry) => {
        const parts = entry.fileName.replace(/\\/g, '/').split('/').filter(Boolean)
        const name = parts[parts.length - 1]
        const isWanted = (name === 'index.html' || name === 'vars.json') && parts.length <= 2
        if (isWanted && parts.length < (found.get(name)?.depth ?? Infinity)) {
          found.set(name, { depth: parts.length, entry })
        }
        zip.readEntry()
      })
      zip.on('end', () => {
        const tooLarge = [...found.values()].some(
          ({ entry }) => entry.uncompressedSize > MAX_ENTRY_BYTES
        )
        if (!found.has('index.html') || tooLarge) {
          return fail(new Error('Not a document that can be scanned'))
        }
        Promise.all([read('index.html'), read('vars.json')]).then(([html, vars]) => {
          zip.close()
          resolve({ html, vars })
        }, fail)
      })
      zip.readEntry()
    })
  })
}
