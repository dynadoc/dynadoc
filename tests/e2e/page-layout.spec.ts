/**
 * Paginated and Flow show the same open text: switching between them keeps what was
 * typed a moment ago, its history, the cursor and the place the reader is at.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import {
  documentTabs,
  expectSavedToDisk,
  newTextDocument,
  textEditor,
  typeKeys,
  uniqueToken
} from './support/app'

const mode = (page: Page, name: 'Paginated' | 'Flow'): Locator =>
  page.locator('.utility-bar').getByRole('button', { name, exact: true })
const pages = (page: Page): Locator =>
  page.locator('.tiptap.ProseMirror').filter({ visible: true }).locator('.rm-page-break')

async function write(page: Page, lines: number): Promise<Locator> {
  const editor = await newTextDocument(page)
  await editor.evaluate((element, count) => {
    const text = Array.from({ length: count }, (_, i) =>
      i % 30 ? `<p>line${i}</p>` : `<h1>Chapter ${i / 30 + 1}</h1>`
    ).join('')
    const data = new DataTransfer()
    data.setData('text/html', `${text}<table><tbody><tr><td>cell</td></tr></tbody></table>`)
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  }, lines)
  await expect.poll(() => pages(page).count()).toBeGreaterThan(2)
  return editor
}

const topOf = async (line: Locator): Promise<number> => (await line.boundingBox())?.y ?? NaN

test('the text stays the one that is open: history, cursor and place', async ({ page }) => {
  const editor = await write(page, 120)
  const count = await pages(page).count()
  await editor.evaluate((element) => ((element as HTMLElement).dataset.same = 'yes'))

  const line = editor.getByText('line70', { exact: true })
  await line.click()
  await page.keyboard.press('End')
  // Typing right after the paste would be one step of the history with it.
  await page.waitForTimeout(1000)
  const typed = uniqueToken()
  await page.keyboard.type(typed)
  const moved = editor.getByText(`line70${typed}`, { exact: true })
  const before = await topOf(moved)
  await mode(page, 'Flow').click()
  await expect(pages(page)).toHaveCount(0)
  await expect(mode(page, 'Flow')).toHaveAttribute('aria-pressed', 'true')
  await expect(editor).toHaveAttribute('data-same', 'yes')
  await expect.poll(async () => Math.abs((await topOf(moved)) - before)).toBeLessThan(40)

  // The button of the mode that is on changes nothing.
  await mode(page, 'Flow').click()
  await page.waitForTimeout(300)
  await expect(pages(page)).toHaveCount(0)

  // The keyboard and the cursor are where they were.
  await page.keyboard.type('X')
  await expect(editor.getByText(`line70${typed}X`, { exact: true })).toBeVisible()

  await mode(page, 'Paginated').click()
  await expect.poll(() => pages(page).count()).toBe(count)
  await expect(editor.getByText(`line70${typed}X`, { exact: true })).toBeInViewport()

  // What was typed before the switches can still be undone, and only that.
  for (let press = 0; press < 3; press++) {
    if (!(await editor.textContent())?.includes(typed)) break
    await page.keyboard.press('ControlOrMeta+z')
    await page.waitForTimeout(300)
  }
  await expect(editor.getByText('line70', { exact: true })).toHaveCount(1)
  await expect(editor.getByText('line119', { exact: true })).toHaveCount(1)
})

test('switching fast ends in the last mode, and a reload brings it back', async ({ page }) => {
  await write(page, 90)
  const count = await pages(page).count()
  for (let turn = 0; turn < 6; turn++) {
    await mode(page, 'Flow').click()
    await mode(page, 'Paginated').click()
  }
  await expect.poll(() => pages(page).count()).toBe(count)

  const typed = uniqueToken()
  await typeKeys(page, typed)
  await mode(page, 'Flow').click()
  await expect(pages(page)).toHaveCount(0)
  await expectSavedToDisk(typed)
  await page.reload()
  await expect(textEditor(page)).toContainText(typed, { timeout: 60_000 })
  await expect(mode(page, 'Flow')).toHaveAttribute('aria-pressed', 'true')
  await expect(pages(page)).toHaveCount(0)
  await mode(page, 'Paginated').click()
  await expect.poll(() => pages(page).count()).toBe(count)
})

test('each file of a document has its own mode', async ({ page }) => {
  await write(page, 90)
  const add = async (kind: string, name: string): Promise<void> => {
    await page.locator('.new-button').click()
    await page.getByRole('menuitem', { name: /New file in this document/ }).click()
    const dialog = page.getByRole('dialog', { name: 'New file' })
    await dialog.locator(`[data-kind="${kind}"]`).click()
    await dialog.getByLabel('Name').fill(name)
    await dialog.getByRole('button', { name: 'Create' }).click()
  }
  await add('text', 'Notes')
  await expect(documentTabs(page)).toHaveCount(2)
  await expect(mode(page, 'Paginated')).toHaveAttribute('aria-pressed', 'true')
  await mode(page, 'Flow').click()
  await expect(pages(page)).toHaveCount(0)

  await documentTabs(page).first().click()
  await expect(mode(page, 'Paginated')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => pages(page).count()).toBeGreaterThan(2)
  await documentTabs(page).nth(1).click()
  await expect(mode(page, 'Flow')).toHaveAttribute('aria-pressed', 'true')
  await expect(pages(page)).toHaveCount(0)

  // A plain file has no pages to show.
  await add('plain', 'memo')
  await expect(documentTabs(page)).toHaveCount(3)
  await expect(mode(page, 'Paginated')).toHaveCount(0)
})
