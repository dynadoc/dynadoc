/**
 * Office files on the web. The converter is a server of its own: its answers
 * are given here in the shape the bridge gives them.
 *
 * Two presentations imported on the same day land in the same upload folder.
 * Both used it as their document folder, so the second replaced the first.
 */
import type { Page } from '@playwright/test'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import { STUB_ROOT } from './support/env'
import { test, expect } from './support/fixtures'
import { documentTabs, newTextDocument, openApp, textEditor, uniqueToken } from './support/app'

/** The least a presentation needs: one slide with one line of text. */
async function presentationWith(text: string): Promise<Buffer> {
  const zip = new JSZip()
  const office = 'http://schemas.openxmlformats.org'
  const types = 'application/vnd.openxmlformats-officedocument.presentationml'
  const names = `xmlns:a="${office}/drawingml/2006/main" xmlns:r="${office}/officeDocument/2006/relationships" xmlns:p="${office}/presentationml/2006/main"`
  const relations = (...items: [string, string][]): string =>
    `<Relationships xmlns="${office}/package/2006/relationships">${items
      .map(([type, target], i) => {
        const kind = `${office}/officeDocument/2006/relationships/${type}`
        return `<Relationship Id="rId${i + 1}" Type="${kind}" Target="${target}"/>`
      })
      .join('')}</Relationships>`
  zip.file(
    '[Content_Types].xml',
    `<Types xmlns="${office}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="${types}.presentation.main+xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="${types}.slide+xml"/></Types>`
  )
  zip.file('_rels/.rels', relations(['officeDocument', 'ppt/presentation.xml']))
  zip.file('ppt/_rels/presentation.xml.rels', relations(['slide', 'slides/slide1.xml']))
  zip.file(
    'ppt/presentation.xml',
    `<p:presentation ${names}><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst><p:sldSz cx="9144000" cy="5143500"/></p:presentation>`
  )
  zip.file(
    'ppt/slides/slide1.xml',
    `<p:sld ${names}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Text"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="914400" y="914400"/><a:ext cx="5486400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

async function importFile(page: Page, name: string, bytes: Buffer): Promise<void> {
  const chooser = page.waitForEvent('filechooser')
  // Once there is a document to resume, the same button is called "Open".
  await page.getByRole('button', { name: /^(Import a file|Open)$/ }).click()
  await (await chooser).setFiles({ name, mimeType: 'application/octet-stream', buffer: bytes })
}

/** The files under the upload folder that contain `text`, the import aside. */
function documentsWith(text: string): string[] {
  const uploads = path.join(STUB_ROOT, 'home', '.tmp', 'uploads')
  return readdirSync(uploads, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(html|json)$/.test(file))
    .filter((file) => readFileSync(path.join(uploads, file), 'utf8').includes(text))
}

test('a second import keeps the first one', async ({ page }) => {
  await page.route(/\/fs\/upload\?/, async (route) => {
    const remote = new URL(route.request().url()).searchParams.get('path') || ''
    const name = path.basename(remote, '.pptx')
    const file = path.join(STUB_ROOT, remote)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, await presentationWith(name))
    await route.fulfill({ json: { path: remote } })
  })
  const [first, second] = [uniqueToken(), uniqueToken()]
  await openApp(page)
  for (const [index, name] of [first, second].entries()) {
    if (index) await page.getByRole('button', { name: 'Home', exact: true }).first().click()
    await importFile(page, `${name}.pptx`, await presentationWith(name))
    await expect(documentTabs(page)).toHaveCount(index + 1, { timeout: 60_000 })
    await expect(documentTabs(page).nth(index)).toContainText(name)
    await expect.poll(() => documentsWith(name).length, { timeout: 30_000 }).toBeGreaterThan(0)
  }
  expect(documentsWith(first)).not.toEqual([])
})

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const base64 = (text: string): string => Buffer.from(text).toString('base64')

test('a Word file is imported with its text and images', async ({ page }) => {
  const name = uniqueToken()
  await page.route(/\/fs\/upload\?/, async (route) => {
    const remote = new URL(route.request().url()).searchParams.get('path') || ''
    const file = path.join(STUB_ROOT, remote)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, 'docx')
    await route.fulfill({ json: { path: remote } })
  })
  await page.route(/\/api\/document\/convert$/, async (route) => {
    const html = `<html><head><title></title></head><body><p>Text of ${name}</p><p><img src="assets/img/image1.png" style="width: 1in; height: 1in"/></p></body></html>`
    const files = [
      { path: 'index.html', data: base64(html) },
      { path: 'assets/img/image1.png', data: PNG }
    ]
    await route.fulfill({ json: { ok: true, data: 'index.html', files } })
  })
  await openApp(page)
  // A name with "error" in it was taken for a failure.
  await importFile(page, `${name} error.docx`, Buffer.from('docx'))
  await expect(textEditor(page)).toContainText(`Text of ${name}`, { timeout: 60_000 })
  const image = textEditor(page).locator('img.image-renderer')
  await expect(image).toBeVisible()
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBe(1)
})

test('a Word export carries the images and the font of the text', async ({ page }) => {
  let sent = ''
  await page.route(/\/api\/document\/convert$/, async (route) => {
    sent = route.request().postDataBuffer()?.toString('utf8') ?? ''
    // The converter describes a picture with its whole address.
    const made = new JSZip().file('word/document.xml', '<w:p descr="data:image/png;base64,AA"/>')
    const files = [{ path: 'document.docx', data: await made.generateAsync({ type: 'base64' }) }]
    await route.fulfill({ json: { ok: true, data: 'document.docx', files } })
  })
  const remote = `home/${uniqueToken()}.png`
  writeFileSync(path.join(STUB_ROOT, remote), Buffer.from(PNG, 'base64'))
  const text = uniqueToken()
  const editor = await newTextDocument(page)
  await editor.pressSequentially(text)
  await editor.evaluate((element, src) => {
    ;(element as any).editor.commands.insertContent({ type: 'file', attrs: { src } })
  }, remote)
  await expect(editor.locator('img.image-renderer')).toBeVisible()
  // Inserted, the image is selected: only the selection would be offered.
  await editor.evaluate((element) => (element as any).editor.commands.focus('start'))

  const download = page.waitForEvent('download')
  await page
    .getByTitle(/Export to (Word|DOCX)/i)
    .first()
    .click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.docx$/)
  const word = await JSZip.loadAsync(readFileSync(await file.path()))
  expect(await word.file('word/document.xml')?.async('string')).toBe('<w:p/>')
  expect(sent).toContain(text)
  expect(sent).toContain(`src="data:image/png;base64,${PNG}"`)
  expect(sent).toMatch(/<style>body\{font-family:/)
})
