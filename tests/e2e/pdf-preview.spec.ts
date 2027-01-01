/**
 * A PDF of the drive is shown as it is. The PDF viewer was not part of the web
 * build, and the file was read as text.
 */
import type { Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { STUB_ROOT } from './support/env'
import { test, expect } from './support/fixtures'
import { newTextDocument, openApp, uniqueToken } from './support/app'

/** One page with a line of text, and bytes that are not valid UTF-8. */
function pdfWith(text: string): Buffer {
  const stream = `BT /F1 24 Tf 40 100 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ]
  let body = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'
  const offsets = objects.map((object, index) => {
    const offset = body.length
    body += `${index + 1} 0 obj\n${object}\nendobj\n`
    return offset
  })
  const xref = body.length
  const rows = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  body += `xref\n0 6\n0000000000 65535 f \n${rows}`
  body += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(body, 'latin1')
}

async function openFile(page: Page, name: string, bytes: Buffer): Promise<void> {
  await page.route(/\/api\/ipc\/watch\?/, (route) => route.abort('aborted'))
  await page.route(/\/fs\/(public\/)?upload\?/, async (route) => {
    const remote = new URL(route.request().url()).searchParams.get('path') || ''
    const file = path.join(STUB_ROOT, remote)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, bytes)
    await route.fulfill({ json: { path: remote } })
  })
  await openApp(page, { firstVisitOnly: true })
  await page.waitForFunction(() => Boolean(localStorage.getItem('ddoc.access_token')))
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Import a file' }).click()
  await (await chooser).setFiles({ name, mimeType: 'application/octet-stream', buffer: bytes })
}

test('a PDF shows its pages', async ({ page }) => {
  const text = uniqueToken()
  await openFile(page, `${text}.pdf`, pdfWith(text))
  const viewer = page.frameLocator('iframe[src*="/pdfjs/web/viewer.html"]')
  await expect(viewer.getByText(text)).toBeVisible({ timeout: 60_000 })
})

/** The Tiptap editor its root element carries, as far as this test uses it. */
type WithEditor = HTMLElement & {
  editor: { commands: { insertFile: (src: string) => boolean } }
}

// Guards dynadoc#119: a PDF inside a document is drawn by pdfjs-dist, whose
// default build needs a Map method that browsers before Chrome 145 do not have.
test('a PDF inside a document is drawn without Map.getOrInsertComputed', async ({ page }) => {
  await page.addInitScript(() => {
    for (const type of [Map, WeakMap]) {
      Reflect.deleteProperty(type.prototype, 'getOrInsertComputed')
    }
  })
  const name = `${uniqueToken()}.pdf`
  mkdirSync(path.join(STUB_ROOT, 'home'), { recursive: true })
  writeFileSync(path.join(STUB_ROOT, 'home', name), pdfWith('Embedded'))

  const editor = await newTextDocument(page)
  await editor.evaluate((element, src) => {
    ;(element as WithEditor).editor.commands.insertFile(src)
  }, `home/${name}`)

  const drawn = editor.locator('canvas.pdf-page-canvas')
  await expect(drawn).toHaveCount(1, { timeout: 60_000 })
  // The page is white: any dark pixel is its text.
  const hasText = await drawn.evaluate((element) => {
    const canvas = element as HTMLCanvasElement
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    return data.some((value, index) => index % 4 === 0 && value < 100 && data[index + 3] > 200)
  })
  expect(hasText).toBe(true)
})
