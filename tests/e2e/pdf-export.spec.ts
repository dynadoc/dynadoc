/**
 * Export to PDF on the web prints the live document with the desktop's print
 * styles. It used to send a server the page size and no page.
 */
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { test, expect } from './support/fixtures'
import { newTextDocument, uniqueToken } from './support/app'

test('exporting to PDF prints the document alone', async ({ page }) => {
  await page.addInitScript(() => {
    // The dialog itself belongs to the browser. "afterprint" is held back so
    // the page is still set up for printing when the test makes the PDF.
    window.print = () => {
      document.documentElement.dataset.printed = document.title
    }
  })
  const text = uniqueToken()
  const editor = await newTextDocument(page)
  await editor.pressSequentially(text)
  await page.getByTitle('Export to PDF').click()
  await page
    .locator('.modal-card')
    .getByRole('button', { name: 'Export', exact: true })
    .last()
    .click()
  await expect(page.locator('html[data-printed]')).toHaveCount(1)

  const pdf = await getDocument({
    data: new Uint8Array(await page.pdf({ preferCSSPageSize: true, printBackground: true }))
  }).promise
  const first = await pdf.getPage(1)
  const { width, height } = first.getViewport({ scale: 1 })
  // A4, in points.
  expect(Math.round(width)).toBeCloseTo(595, -1)
  expect(Math.round(height)).toBeCloseTo(842, -1)
  const words = (await first.getTextContent()).items
    .map((item) => ('str' in item ? item.str : ''))
    .join(' ')
  expect(words).toContain(text)
  expect(words).not.toContain('Export')

  const title = await page.title()
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  expect(await page.title()).not.toBe('')
  expect(title).not.toMatch(/\.pdf$/)
})
