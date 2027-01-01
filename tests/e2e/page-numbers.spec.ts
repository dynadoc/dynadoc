/**
 * Page numbers: none until one is added, then where and as asked, on the pages
 * asked for. From the ribbon, on the page itself after a double-click, and in the
 * dialog, with undo, a reload and a PDF.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import { expectSavedToDisk, newTextDocument, textEditor } from './support/app'

/** What each page shows: "footer center 1". */
const shown = (page: Page): Promise<string[]> =>
  textEditor(page).evaluate((editor) =>
    [...editor.querySelectorAll<HTMLElement>('.page-number')]
      .map((line) => ({
        edge: line.parentElement!.matches('.rm-page-footer') ? 'footer' : 'header',
        side: line.style.textAlign,
        text: line.textContent,
        top: line.getBoundingClientRect().top
      }))
      .sort((a, b) => a.top - b.top)
      .map(({ edge, side, text }) => `${edge} ${side} ${text}`)
  )

const expectShown = (page: Page, wanted: string[]): Promise<void> =>
  expect.poll(() => shown(page)).toEqual(wanted)

/** Three pages, each with a heading. */
async function threePages(page: Page): Promise<void> {
  const editor = await newTextDocument(page)
  await editor.evaluate((element) => {
    const lines = Array.from({ length: 96 }, (_, i) =>
      i % 32 ? `<p>line${i}</p>` : `<h1>Chapter ${i / 32 + 1}</h1>`
    ).join('')
    const data = new DataTransfer()
    data.setData('text/html', lines)
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  })
  await expect.poll(() => page.locator('.rm-page-break').count()).toBe(3)
}

const goTo = async (page: Page, text: string): Promise<void> => {
  await textEditor(page).getByText(text, { exact: true }).click()
  await page.waitForTimeout(100)
}

async function openMenu(page: Page): Promise<void> {
  await page.getByText('Insert', { exact: true }).first().click()
  await page.locator('.ribbon-body-wrapper').getByText('Page Number', { exact: true }).click()
  await expect(page.locator('[data-role="page-number-gallery"]')).toBeVisible()
}

const controls = (page: Page): Locator => page.locator('[data-role="page-number-editor"]')

async function place(page: Page, name: string): Promise<void> {
  await openMenu(page)
  await page.getByRole('option', { name, exact: true }).click()
  await expect(controls(page)).toBeVisible()
}

test('a page number is added from the ribbon, changed on its page, undone and kept', async ({
  page
}) => {
  await threePages(page)
  await expectShown(page, [])

  await place(page, 'Footer center')
  await expectShown(page, ['footer center 1', 'footer center 2', 'footer center 3'])
  await page.keyboard.press('Escape')
  await expect(controls(page)).toHaveCount(0)

  // A double-click on the number of the second page.
  await textEditor(page).locator('.page-number > span').nth(1).dblclick()
  await controls(page).getByRole('button', { name: 'Page number format' }).click()
  await controls(page).getByLabel('Format', { exact: true }).selectOption('lower-roman')
  await controls(page).getByRole('button', { name: 'Right', exact: true }).click()
  await controls(page).getByText('From current page').click()
  await controls(page).getByRole('button', { name: 'OK' }).click()
  const changed = ['footer center 1', 'footer right ii', 'footer right iii']
  await expectShown(page, changed)

  await controls(page).getByRole('button', { name: 'Renumber' }).click()
  await controls(page).getByRole('spinbutton').fill('7')
  await page.keyboard.press('Enter')
  await expectShown(page, ['footer center 1', 'footer right vii', 'footer right viii'])

  // A click in the text ends it.
  await goTo(page, 'line50')
  await expect(controls(page)).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+z')
  await expectShown(page, changed)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expectShown(page, ['footer center 1', 'footer right vii', 'footer right viii'])

  await expectSavedToDisk('line95')
  await page.reload()
  await expect(textEditor(page)).toContainText('line95')
  await expectShown(page, ['footer center 1', 'footer right vii', 'footer right viii'])
})

test('a page number is removed from one page, then from all', async ({ page }) => {
  await threePages(page)
  await goTo(page, 'line5')
  await place(page, 'Header outside')
  await expectShown(page, ['header right 1', 'header left 2', 'header right 3'])

  await controls(page).getByRole('button', { name: 'Remove page number' }).click()
  await controls(page).getByRole('button', { name: 'Current page', exact: true }).click()
  await expectShown(page, ['header left 2', 'header right 3'])
  await expect(controls(page)).toHaveCount(0)

  await openMenu(page)
  await page.getByText('Remove Page Numbers').click()
  await expectShown(page, [])
})

test('the dialog sets the place, the chapter and the start', async ({ page }) => {
  await threePages(page)
  await openMenu(page)
  await page.getByText('Insert Page Number...').click()
  const dialog = page.getByRole('dialog', { name: 'Page Number' })
  await dialog.getByLabel('Position').selectOption('header-left')
  await dialog.getByText('Include chapter number').click()
  await dialog.getByRole('spinbutton', { name: 'Start at' }).fill('4')
  await dialog.getByRole('button', { name: 'OK' }).click()
  await expect(dialog).toBeHidden()
  await expectShown(page, ['header left 1-4', 'header left 3-5', 'header left 3-6'])

  // From the top to the bottom: it does not stay in both.
  await openMenu(page)
  await page.getByText('Format Page Numbers...').click()
  await dialog.getByLabel('Position').selectOption('footer-right')
  await dialog.getByText('Include chapter number').click()
  await page.keyboard.press('Enter')
  await expectShown(page, ['footer right 4', 'footer right 5', 'footer right 6'])
})

test('a section has numbers of its own, and a page break fills its page', async ({ page }) => {
  await threePages(page)
  await goTo(page, 'line10')
  await page.keyboard.press('End')
  await page.getByText('Insert', { exact: true }).first().click()
  await page.locator('.ribbon-body-wrapper').getByText('Breaks', { exact: true }).click()
  await page.getByText('Section Break', { exact: true }).click()

  const pageOf = (text: string): Promise<number> =>
    textEditor(page).evaluate((editor, wanted) => {
      const line = [...editor.querySelectorAll('p')].find((p) => p.textContent === wanted)!
      const { bottom } = line.getBoundingClientRect()
      return [...editor.querySelectorAll('.rm-page-break > .breaker')].filter(
        (end) => end.getBoundingClientRect().top < bottom
      ).length
    }, text)
  await expect.poll(() => pageOf('line11')).toBe(1)

  // A line more above the break: what follows still starts the next page.
  await goTo(page, 'line5')
  await page.keyboard.press('End')
  for (let i = 0; i < 4; i++) await page.keyboard.press('Enter')
  await page.waitForTimeout(500)
  expect(await pageOf('line11')).toBe(1)
  expect(await pageOf('line10')).toBe(0)

  await place(page, 'Footer left')
  await page.keyboard.press('Escape')
  await goTo(page, 'line12')
  await openMenu(page)
  await page.getByText('Format Page Numbers...').click()
  const dialog = page.getByRole('dialog', { name: 'Page Number' })
  await dialog.getByLabel('Format').selectOption('upper-alpha')
  await dialog.getByRole('spinbutton', { name: 'Start at' }).fill('1')
  await dialog.getByText('Current section').click()
  await dialog.getByRole('button', { name: 'OK' }).click()
  await expect
    .poll(async () => (await shown(page)).slice(0, 3))
    .toEqual(['footer left 1', 'footer left A', 'footer left B'])
})

test('a number in the text is that of its page', async ({ page }) => {
  await threePages(page)
  await goTo(page, 'line50')
  await page.keyboard.press('End')
  await openMenu(page)
  await page.getByText('Current Position').hover()
  await page.locator('.submenu').getByText('Page Number', { exact: true }).click()
  await expect(textEditor(page).locator('[data-page-field]')).toHaveText('2')
})
