/**
 * Export to PDF on the web prints the live document with the desktop's print
 * styles. It used to send a server the page size and no page.
 */
import type { Locator, Page } from '@playwright/test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { test, expect } from './support/fixtures'
import { newTextDocument, uniqueToken } from './support/app'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    // The dialog itself belongs to the browser. "afterprint" is held back so
    // the page is still set up for printing when the test makes the PDF.
    window.print = () => {
      document.documentElement.dataset.printed = document.title
    }
  })
})

/** Exports, with the options `choose` sets in the dialog, and reads the PDF. */
async function exportPdf(page: Page, choose?: (dialog: Page['locator']) => Promise<unknown>) {
  await page.getByTitle('Export to PDF').click()
  await choose?.((selector, options) =>
    page.locator('.modal-card').last().locator(selector, options)
  )
  await page
    .locator('.modal-card')
    .getByRole('button', { name: 'Export', exact: true })
    .last()
    .click()
  await expect(page.locator('html[data-printed]')).toHaveCount(1)
  const pdf = await getDocument({
    data: new Uint8Array(await page.pdf({ preferCSSPageSize: true, printBackground: true }))
  }).promise
  const pages: string[] = []
  for (let number = 1; number <= pdf.numPages; number++) {
    const { items } = await (await pdf.getPage(number)).getTextContent()
    pages.push(items.map((item) => ('str' in item ? item.str : '')).join(' '))
  }
  return { pdf, pages }
}

const finishPrinting = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event('afterprint')))

test('exporting to PDF prints the document alone', async ({ page }) => {
  const text = uniqueToken()
  const editor = await newTextDocument(page)
  await editor.pressSequentially(text)
  const { pdf, pages } = await exportPdf(page)

  const { width, height } = (await pdf.getPage(1)).getViewport({ scale: 1 })
  // A4, in points.
  expect(Math.round(width)).toBeCloseTo(595, -1)
  expect(Math.round(height)).toBeCloseTo(842, -1)
  expect(pages).toHaveLength(1)
  expect(pages[0]).toContain(text)
  expect(pages[0]).not.toContain('Export')

  const title = await page.title()
  await finishPrinting(page)
  expect(await page.title()).not.toBe('')
  expect(title).not.toMatch(/\.pdf$/)
})

test('a PDF keeps the numbers of the lists in lists', async ({ page }) => {
  await newTextDocument(page)
  for (const [text, key] of [['1. One'], ['Two', 'Tab'], ['Three', 'Tab'], ['Four']]) {
    if (text !== '1. One') await page.keyboard.press('Enter')
    if (key) await page.keyboard.press(key)
    await page.keyboard.type(text)
  }
  const { pages } = await exportPdf(page)
  const text = pages.join(' ').replace(/\s+/g, ' ')
  expect(text).toContain('1. One a) Two i. Three ii. Four')
  await finishPrinting(page)
})

test('a PDF of the selection holds what is selected and nothing else', async ({ page }) => {
  const editor = await newTextDocument(page)
  // Enough lines before the selection to fill more than a page.
  await editor.evaluate((element) => {
    const lines = Array.from({ length: 60 }, (_, i) => `<p>before${i}</p>`).join('')
    const data = new DataTransfer()
    data.setData('text/html', `${lines}<p>left middle right</p><ul><li>item</li></ul>`)
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  })
  await editor.getByText('left middle right').evaluate((line) => {
    const text = line.firstChild!
    getSelection()!.setBaseAndExtent(text, 'left '.length, text, 'left middle'.length)
  })
  await expect.poll(() => page.evaluate(() => String(getSelection()))).toBe('middle')

  const { pages } = await exportPdf(page, (dialog) =>
    dialog('label', { hasText: 'Selection only' }).getByRole('checkbox').check()
  )
  expect(pages.map((text) => text.trim())).toEqual(['middle'])

  await finishPrinting(page)
  await expect(page.locator('.print-outside-selection')).toHaveCount(0)
  await expect(editor).toContainText('left middle right')
})

test('a PDF with a watermark has it on every page', async ({ page }) => {
  const editor = await newTextDocument(page)
  await editor.evaluate((element) => {
    const data = new DataTransfer()
    data.setData('text/html', Array.from({ length: 90 }, (_, i) => `<p>line${i}</p>`).join(''))
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  })
  const { pages } = await exportPdf(page, async (dialog) => {
    await dialog('label', { hasText: 'Watermark' }).getByRole('checkbox').check()
    await dialog('input[placeholder="Confidential"]').fill('Draft copy')
  })
  expect(pages.length).toBeGreaterThan(1)
  for (const text of pages) expect(text).toContain('Draft copy')
  expect(pages.join()).not.toContain('Saved')

  await finishPrinting(page)
  await expect(page.locator('.print-watermark')).toHaveCount(0)
})

/** The lines that start on each page. */
const linesOnScreen = (editor: Locator): Promise<string[][]> =>
  editor.evaluate((element) => {
    const ends = [...element.querySelectorAll('.rm-page-break > .breaker')].map(
      (end) => end.getBoundingClientRect().top
    )
    const pages: string[][] = ends.map(() => [])
    for (const line of element.querySelectorAll('p')) {
      const range = document.createRange()
      range.selectNodeContents(line)
      const top = range.getClientRects()[0]?.top
      const name = /^line\d+/.exec(line.textContent ?? '')?.[0]
      if (name) pages[ends.filter((end) => end < top).length].push(name)
    }
    return pages
  })

test('a PDF has the pages of the screen, with their numbers', async ({ page }) => {
  const editor = await newTextDocument(page)
  const count = 260
  await editor.evaluate((element, count) => {
    const data = new DataTransfer()
    const lines = Array.from({ length: count }, (_, i) =>
      i === 60 ? `<p>line${i} ${'and more words '.repeat(300)}</p>` : `<p>line${i}</p>`
    )
    data.setData('text/html', lines.join(''))
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  }, count)
  await editor.getByText('line10', { exact: true }).click()
  await page.keyboard.press('End')
  await page.getByText('Insert', { exact: true }).first().click()
  const ribbon = page.locator('.ribbon-body-wrapper')
  await ribbon.getByText('Breaks', { exact: true }).click()
  await page.getByText('Page Break', { exact: true }).click()
  await ribbon.getByText('Page Number', { exact: true }).click()
  await page.getByRole('option', { name: 'Footer center' }).click()
  const controls = page.locator('[data-role="page-number-editor"]')
  await controls.getByRole('button', { name: 'Page number format' }).click()
  await controls.getByLabel('Format', { exact: true }).selectOption('page-of')
  await controls.getByRole('button', { name: 'OK' }).click()
  await expect(editor.locator('.page-number').first()).toHaveText(/^Page 1 of \d+$/)

  const onScreen = await linesOnScreen(editor)
  expect(onScreen[0]).toHaveLength(11)
  expect(onScreen.flat()).toHaveLength(count)

  // Printed while the controls are open: they stay on the screen.
  const { pages } = await exportPdf(page)
  expect(pages.map((text) => text.match(/line\d+/g))).toEqual(onScreen)
  pages.forEach((text, i) => {
    expect(text).toContain(`Page ${i + 1} of ${pages.length}`)
    expect(text).not.toContain('Renumber')
  })
  await finishPrinting(page)
  await expect(page.locator('.print-sheets, .print-page-start')).toHaveCount(0)
})

test('a PDF has the headers of the screen, of different heights', async ({ page }) => {
  const editor = await newTextDocument(page)
  await editor.evaluate((element) => {
    const data = new DataTransfer()
    const lines = Array.from({ length: 110 }, (_, i) =>
      i === 30 ? `<p>line${i} ${'and more words '.repeat(300)}</p>` : `<p>line${i}</p>`
    )
    data.setData('text/html', lines.join(''))
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  })
  await expect(editor).toContainText('line109')
  await editor.locator('.rm-first-page-header').scrollIntoViewIfNeeded()
  const box = (await editor.locator('.rm-first-page-header').boundingBox())!
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
  const live = page.locator('[data-role="header-footer-editor"]')
  await expect(live.locator('.text .ProseMirror')).toBeFocused()
  await page.keyboard.type('Usual')
  const ribbon = page.locator('.ribbon-body-wrapper')
  await ribbon.getByLabel('Different First Page').check()
  await live.locator('.text .ProseMirror').click()
  for (const word of ['Cover', 'of', 'the', 'report']) {
    await page.keyboard.type(word)
    await page.keyboard.press('Enter')
  }
  await expect
    .poll(async () => (await editor.locator('.rm-first-page-header').boundingBox())!.height)
    .toBeGreaterThan(100)
  await page.waitForTimeout(500)
  const onScreen = await linesOnScreen(editor)

  // Printed while the header is changed: it is in the PDF as well.
  const { pages } = await exportPdf(page)
  expect(pages.map((text) => text.match(/line\d+/g))).toEqual(onScreen)
  pages.forEach((text, i) => {
    expect(text.includes('Cover')).toBe(i === 0)
    expect(text.includes('Usual')).toBe(i > 0)
    expect(text).not.toContain('First Page Header')
  })
  await finishPrinting(page)
  await expect(page.locator('.print-sheets, .print-page-start')).toHaveCount(0)
})

test('a PDF has the final text, without tracked changes and comments', async ({ page }) => {
  const editor = await newTextDocument(page)
  const by = 'data-id="a" data-author="Ana" data-at="1796119200000"'
  await editor.evaluate(
    (dom, html) =>
      (
        dom as HTMLElement & { editor: { commands: { setContent: (html: string) => void } } }
      ).editor.commands.setContent(html),
    `<p>The <del ${by} data-change="delete">sleeping</del><ins ${by} data-change="insert">resting</ins> <span data-word-comment-id="c" data-word-comment-author="Ana" data-word-comment-thread='[{"id":"1","author":"Ana","text":"Which one?","createdAt":1}]'>cat</span>.</p>`
  )
  await expect(page.locator('.comment-card')).toHaveCount(1)
  const { pages } = await exportPdf(page)
  const text = pages.join(' ').replace(/\s+/g, ' ')
  expect(text).toMatch(/The ?resting ?cat/)
  expect(text).not.toContain('sleeping')
  expect(text).not.toContain('Which one?')
  await finishPrinting(page)
})
