/**
 * The status bar: the page and the words on the left, and the buttons that change how the
 * document is shown. Each button does something, and only those of its kind are there.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import { createFromDashboard, newTextDocument, openApp } from './support/app'

const bar = (page: Page): Locator => page.locator('#status-bar')
const button = (page: Page, name: string): Locator =>
  bar(page).getByRole('button', { name, exact: true })
const count = (page: Page, what: 'page' | 'words' | 'slide'): Locator =>
  bar(page).locator(`[data-count="${what}"]`)

async function threePages(page: Page): Promise<Locator> {
  const editor = await newTextDocument(page)
  await editor.evaluate((element) => {
    const { editor } = element as HTMLElement & {
      editor: { commands: Record<string, CallableFunction> }
    }
    const lines = Array.from({ length: 96 }, (_, i) => `<p>line ${i}</p>`)
    editor.commands.setContent(lines.join(''))
  })
  return editor
}

test('the page and the words follow the text, the scrolling and the selection', async ({
  page
}) => {
  const editor = await threePages(page)
  await expect(count(page, 'words')).toHaveText('Words: 192')
  await expect(count(page, 'page')).toHaveText('Page: 1/3')
  await editor.getByText('line 95', { exact: true }).scrollIntoViewIfNeeded()
  await expect(count(page, 'page')).toHaveText('Page: 3/3')
  await editor.getByText('line 95', { exact: true }).click({ clickCount: 3 })
  await expect(count(page, 'words')).toHaveText('Words: 2/192')

  await count(page, 'words').click()
  const dialog = page.getByRole('dialog', { name: 'Word Count' })
  await expect(dialog.locator('[data-count="paragraphs"] td').last()).toHaveText('96')
  await expect(dialog.locator('[data-count="words"] td').first()).toHaveText('2')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  await count(page, 'page').click()
  await page.getByPlaceholder('1 - 3').fill('2')
  await page.keyboard.press('Enter')
  await expect(count(page, 'page')).toHaveText('Page: 2/3')
})

test('a text is read on one page or two, and the editor goes on there', async ({ page }) => {
  await threePages(page)
  await expect(count(page, 'page')).toHaveText('Page: 1/3')
  await button(page, 'Reading View').click()
  const reading = page.getByRole('dialog', { name: 'Reading View' })
  const pages = reading.locator('.reading-page')
  await expect(pages).toHaveCount(1)
  const first = pages.first()
  const inside = (text: string): Promise<boolean> =>
    first.evaluate((element, text) => {
      const box = element.getBoundingClientRect()
      const line = [...element.querySelectorAll('p')].find((p) => p.textContent === text)
      const place = line?.getBoundingClientRect()
      return !!place && place.top >= box.top && place.bottom <= box.bottom
    }, text)
  expect(await inside('line 0')).toBe(true)
  // Nothing of the editor is over it.
  const isOnTop = await reading.evaluate((element) =>
    [0.02, 0.24, 0.5, 0.98].every((y) =>
      [0.01, 0.5, 0.9].every((x) =>
        element.contains(document.elementFromPoint(innerWidth * x, innerHeight * y))
      )
    )
  )
  expect(isOnTop).toBe(true)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(first).toHaveAttribute('data-page', '3')
  expect(await inside('line 0')).toBe(false)
  expect(await inside('line 95')).toBe(true)
  await page.keyboard.press('Escape')
  await expect(reading).toHaveCount(0)
  await expect(count(page, 'page')).toHaveText('Page: 3/3')

  await button(page, 'Two-Page Spread').click()
  await expect(reading.locator('.pages')).toBeFocused()
  await page.keyboard.press('Home')
  await expect(pages).toHaveCount(2)
  await expect(reading.locator('output')).toHaveText('1 - 2 / 3')
  await reading.getByRole('button', { name: 'Close' }).click()
})

test('the looks of the page, its layout and its size change', async ({ page }) => {
  const editor = await threePages(page)
  await button(page, 'Eye Protection').click()
  await expect(editor).toHaveCSS('background-color', 'rgb(199, 237, 204)')
  await button(page, 'Dark Mode Canvas').click()
  const paper = page.locator('.page-frame').filter({ has: editor })
  await expect(paper).toHaveCSS('filter', /invert/)
  await expect(button(page, 'Eye Protection')).toHaveAttribute('aria-pressed', 'false')
  await button(page, 'Dark Mode Canvas').click()
  await expect(paper).toHaveCSS('filter', 'none')

  await bar(page).getByRole('button', { name: 'Flow', exact: true }).click()
  await expect(button(page, 'Print Layout')).toHaveAttribute('aria-pressed', 'false')
  await expect(count(page, 'page')).toHaveCount(0)
  await button(page, 'Print Layout').click()
  await expect(count(page, 'page')).toHaveText(/^Page: \d\/3$/)

  await button(page, 'Page size').click()
  await page.getByRole('button', { name: 'A5', exact: true }).click()
  await expect(button(page, 'Page size')).toHaveText('A5')
  await expect(count(page, 'page')).not.toHaveText(/\/3$/)
})

test('the panes, the messages and the focus mode open and close', async ({ page }) => {
  const editor = await threePages(page)
  await button(page, 'Outline View').click()
  await expect(page.locator('#outline-pane')).toBeVisible()
  await button(page, 'Outline View').click()
  await expect(page.locator('#outline-pane')).toBeHidden()
  await button(page, 'Comments').click()
  await expect(page.getByRole('button', { name: 'comments' }).last()).toBeVisible()
  await button(page, 'Comments').click()

  await button(page, 'Check Accessibility').click()
  await expect(page.getByText('Heading order issues: 0')).toBeVisible()
  await page.keyboard.press('Escape')
  await page
    .getByRole('button', { name: 'OK' })
    .click({ timeout: 2000 })
    .catch(() => undefined)
  await button(page, 'Notifications').click()
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toHaveCount(0)

  await button(page, 'Focus Mode (Hide UI)').click()
  await expect(page.locator('#title-bar')).toBeHidden()
  await expect(editor).toBeVisible()
  await button(page, 'Focus Mode (Hide UI)').click()
  await expect(page.locator('#title-bar')).toBeVisible()
})

test('the zoom of the bar, its window and the View tab are the same', async ({ page }) => {
  await threePages(page)
  const percent = bar(page)
    .getByRole('button', { name: /^\d+%$/ })
    .filter({ visible: true })
  await expect(percent).toHaveText(/100%/)
  await button(page, 'Zoom in').click()
  await expect(percent).toHaveText(/110%/)
  await percent.click()
  const dialog = page.getByRole('dialog', { name: 'Zoom' })
  await dialog.getByRole('button', { name: '75%' }).click()
  await dialog.getByRole('button', { name: 'OK' }).click()
  await expect(percent).toHaveText(/75%/)
  await page.getByText('View', { exact: true }).first().click()
  await page
    .getByTitle(/^One Page — /)
    .first()
    .click()
  await expect(percent).not.toHaveText(/75%/)
  await page
    .getByTitle(/^100% — /)
    .first()
    .click()
  await expect(percent).toHaveText(/100%/)
})

test('a presentation has its slides, notes and comments, and a sheet no pages', async ({
  page
}) => {
  await openApp(page)
  await createFromDashboard(page, 'Presentation')
  await expect(page.locator('.konvajs-content').first()).toBeVisible({ timeout: 60_000 })
  await expect(count(page, 'slide')).toHaveText('Slide: 1/1')
  await page.getByTitle('New slide', { exact: true }).click()
  await page.getByRole('menuitem', { name: 'Title and content' }).click()
  await expect(count(page, 'slide')).toHaveText('Slide: 2/2')
  await expect(button(page, 'Two-Page Spread')).toHaveCount(0)

  await button(page, 'Notes').click()
  await expect(page.locator('.notes-input')).toBeVisible()
  await button(page, 'Comments').click()
  await expect(page.locator('.notes-input')).toHaveCount(0)
  await button(page, 'Comments').click()

  await button(page, 'Slide Sorter').click()
  await expect(page.locator('.slide-sorter.is-whole')).toBeVisible()
  await page.locator('.sorter-item .thumb').first().dblclick()
  await expect(page.locator('.slide-sorter.is-whole')).toHaveCount(0)
  await expect(count(page, 'slide')).toHaveText('Slide: 1/2')

  await button(page, 'Reading View').click()
  const reading = page.getByRole('dialog', { name: 'Reading View' })
  await expect(reading.locator('output')).toHaveText('1 / 2')
  await page.keyboard.press('End')
  await expect(reading.locator('output')).toHaveText('2 / 2')
  await page.keyboard.press('Escape')
  await expect(count(page, 'slide')).toHaveText('Slide: 2/2')
})
