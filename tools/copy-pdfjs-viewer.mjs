/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain JavaScript, read by Vite as it is: there is nowhere to write a type. */
import fs from 'node:fs'
import path from 'node:path'

const DEMO_PDF = 'compressed.tracemonkey-pldi-09.pdf'

/**
 * Copies the vendored pdf.js viewer next to the bundle. The app opens it by URL
 * (/pdfjs/web/viewer.html), so Vite does not see it, and it is not in public/.
 *
 * @param {string} source folder of the viewer
 * @returns {import('vite').Plugin}
 */
export function copyPdfjsViewer(source) {
  let outDir = ''
  return {
    name: 'ddoc-copy-pdfjs-viewer',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const destination = path.join(outDir, 'pdfjs')
      fs.cpSync(source, destination, {
        recursive: true,
        filter: (from) => !from.endsWith('.map') && path.basename(from) !== DEMO_PDF
      })
      // Fail the build rather than ship a viewer that 404s: that went unnoticed
      // for months because nothing checked.
      const entry = path.join(destination, 'web', 'viewer.html')
      const worker = path.join(destination, 'build', 'pdf.worker.mjs')
      for (const required of [entry, worker]) {
        if (!fs.existsSync(required)) {
          this.error(`ddoc-copy-pdfjs-viewer did not produce ${required}`)
        }
      }
    }
  }
}
