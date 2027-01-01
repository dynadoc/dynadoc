/**
 * A PDF of the drive is shown as it is. The PDF viewer was not part of the web
 * build, and the file was read as text.
 */
import type { Locator, Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { STUB_ROOT } from './support/env'
import { test, expect } from './support/fixtures'
import { newTextDocument, openApp, uniqueToken } from './support/app'

/** One page with a line of text, and bytes that are not valid UTF-8. */
function pdfWith(text: string, height = 200): Buffer {
  const stream = `BT /F1 24 Tf 40 100 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 ${height}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>`,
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
  editor: { commands: { insertFile: (src: string) => boolean; clearContent: () => boolean } }
}

/** Puts a PDF on the drive, and in a new document. */
async function embedPdf(
  page: Page,
  name: string,
  beforeInsert?: () => Promise<void>
): Promise<{ editor: Locator; drawn: Locator; file: string }> {
  const file = path.join(STUB_ROOT, 'home', name)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, pdfWith('Embedded'))
  const editor = await newTextDocument(page)
  await beforeInsert?.()
  await editor.evaluate((element, src) => {
    ;(element as WithEditor).editor.commands.insertFile(src)
  }, `home/${name}`)
  const drawn = editor.locator('canvas.pdf-page-canvas')
  await expect(drawn).toHaveCount(1, { timeout: 60_000 })
  return { editor, drawn, file }
}

/** The app's file watching, and the way this test announces a change. */
type WatchWindow = Window & {
  api: {
    watchFile: (filePath: string, callerId: string) => void
    unwatchFile: (filePath: string, callerId: string) => void
    onFileChange: (listener: (content: string, callerId: string) => void) => void
  }
  fileChanged: (fileName: string) => number
}

/** The pdf.js workers still running: one for each open PDF. */
const pdfWorkers = (page: Page): number =>
  page.workers().filter((worker) => /pdf\.worker/.test(worker.url())).length

const heightToWidth = (canvas: Locator): Promise<number> =>
  canvas.evaluate((element) => {
    const { width, height } = element as HTMLCanvasElement
    return Math.round((height / width) * 10) / 10
  })

// Guards dynadoc#119: a PDF inside a document is drawn by pdfjs-dist, whose
// default build needs a Map method that browsers before Chrome 145 do not have.
test('a PDF inside a document is drawn without Map.getOrInsertComputed', async ({ page }) => {
  await page.addInitScript(() => {
    for (const type of [Map, WeakMap]) {
      Reflect.deleteProperty(type.prototype, 'getOrInsertComputed')
    }
  })
  const { drawn } = await embedPdf(page, `${uniqueToken()}.pdf`)
  // The page is white: any dark pixel is its text.
  const hasText = await drawn.evaluate((element) => {
    const canvas = element as HTMLCanvasElement
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
    return data.some((value, index) => index % 4 === 0 && value < 100 && data[index + 3] > 200)
  })
  expect(hasText).toBe(true)
})

test('a PDF whose name contains a "%" is drawn', async ({ page }) => {
  await embedPdf(page, `${uniqueToken()} 100%.pdf`)
})

test('a PDF is released with its block', async ({ page }) => {
  const { editor, drawn } = await embedPdf(page, `${uniqueToken()}.pdf`)
  await expect.poll(() => pdfWorkers(page)).toBe(1)

  await editor.evaluate((element) => {
    ;(element as WithEditor).editor.commands.clearContent()
  })
  await expect(drawn).toHaveCount(0)
  // An error thrown by the cleanup fails the test through the guard.
  await expect.poll(() => pdfWorkers(page)).toBe(0)
})

test('a PDF that changes on the disk is drawn again', async ({ page, guard }) => {
  guard.allowConsoleError(/PDF Render Error/, 'the test writes a file that is not a PDF')
  const name = `${uniqueToken()}.pdf`
  // No bridge here tells the web app that a file changed, so the test stands in
  // for the desktop's file watcher.
  const { editor, drawn, file } = await embedPdf(page, name, () =>
    page.evaluate(() => {
      const scope = window as unknown as WatchWindow
      const watched = new Map<string, string>()
      const listeners: Array<(content: string, callerId: string) => void> = []
      scope.api.watchFile = (filePath: string, callerId: string) => watched.set(callerId, filePath)
      scope.api.unwatchFile = (_filePath: string, callerId: string) => watched.delete(callerId)
      scope.api.onFileChange = (listener: (typeof listeners)[number]) =>
        void listeners.push(listener)
      scope.fileChanged = (fileName: string) => {
        const ids = [...watched].filter(([, filePath]) => filePath.endsWith(fileName))
        for (const [callerId] of ids) for (const listener of listeners) listener('', callerId)
        return ids.length
      }
    })
  )
  const change = async (content: Buffer): Promise<void> => {
    writeFileSync(file, content)
    expect(
      await page.evaluate((n) => (window as unknown as WatchWindow).fileChanged(n), name)
    ).toBe(1)
  }
  const unreachable = editor.getByText('Document unreachable')
  const processing = editor.getByText('Processing PDF')
  expect(await heightToWidth(drawn)).toBe(0.5)

  await change(pdfWith('Square', 400))
  await expect.poll(() => drawn.count()).toBe(1)
  await expect.poll(() => heightToWidth(drawn)).toBe(1)
  await expect(processing).toHaveCount(0)

  // Read while it is being written, then complete: the block recovers.
  await change(Buffer.from('not a PDF'))
  await expect(unreachable).toBeVisible()
  await expect(processing).toHaveCount(0)
  await change(pdfWith('Flat', 120))
  await expect(drawn).toHaveCount(1)
  await expect.poll(() => heightToWidth(drawn)).toBe(0.3)
  await expect(unreachable).toHaveCount(0)
  await expect(processing).toHaveCount(0)

  // Two changes in a row: only the last one is drawn.
  writeFileSync(file, pdfWith('Square', 400))
  await page.evaluate((n) => {
    const scope = window as unknown as WatchWindow
    scope.fileChanged(n)
    setTimeout(() => scope.fileChanged(n), 30)
  }, name)
  await expect.poll(async () => ((await drawn.count()) === 1 ? heightToWidth(drawn) : 0)).toBe(1)
  await expect(processing).toHaveCount(0)
  await expect(drawn).toHaveCount(1)
  await expect.poll(() => pdfWorkers(page)).toBe(1)
})
