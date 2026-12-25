/**
 * Replace in the find bar of a text document.
 *
 * Guards dynadoc#140: a phrase split by formatting is found and replaced, a
 * variable chip is left alone, one undo reverts the replace, the ribbon's
 * Replace button opens this row rather than the multi-file search, and
 * replacing is off in Suggesting and Viewing modes. The matching rules are
 * covered case by case in tests/smoke/find-replace.test.mjs.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import {
  createVariableFromMenu,
  expectSavedToDisk,
  newTextDocument,
  typeKeys,
  uniqueToken
} from './support/app'

/** The Tiptap editor its root element carries, as far as this test uses it. */
type WithEditor = HTMLElement & {
  editor?: { commands: { undo: () => boolean; redo: () => boolean } }
}

/**
 * Undo and redo go through the editor: until dynadoc#147 is fixed, one Ctrl+Z
 * undoes two steps.
 */
const history = (editor: Locator, step: 'undo' | 'redo'): Promise<boolean> =>
  editor.evaluate(
    (element, name) => Boolean((element as WithEditor).editor?.commands[name]()),
    step
  )

const findBar = (page: Page): Locator => page.locator('.find-bar').filter({ visible: true })

test('replaces a phrase split by formatting, in one undo step', async ({ page }) => {
  const editor = await newTextDocument(page)
  const token = uniqueToken()
  await typeKeys(page, 'Acme Corp')
  await page.keyboard.press('Enter')
  await typeKeys(page, `Acme Corp ${token} @acme`)
  await createVariableFromMenu(page, 'Acme Corp', { name: `acme${token}` })
  // Bold "Corp" in the first line.
  await editor.locator('p').first().click()
  await page.keyboard.press('End')
  for (let i = 0; i < 'Corp'.length; i++) await page.keyboard.press('Shift+ArrowLeft')
  await page
    .getByTitle(/^Bold —/)
    .first()
    .click()
  const bold = editor.locator('[style*="font-weight"]')
  await expect(bold).toHaveText('Corp')
  const before = await editor.innerText()
  // Saved means these edits are an undo step of their own.
  await expectSavedToDisk('font-weight')
  await expectSavedToDisk(token)

  await page.keyboard.press('ControlOrMeta+h')
  const bar = findBar(page)
  await expect(bar.getByPlaceholder('Find', { exact: true })).toBeFocused()
  await typeKeys(page, 'acme corp')
  await expect(bar).toContainText('1 / 2')

  // The shortcut brings the keyboard to the replace field once there is a query.
  await page.keyboard.press('ControlOrMeta+h')
  await expect(bar.getByLabel('Replace with')).toBeFocused()
  await typeKeys(page, 'Globex')
  await page.keyboard.press('Enter')
  await expect(editor).toContainText('Globex')
  await expect(bold).toHaveCount(0)
  await expect(bar).toContainText('1 / 1')
  expect(await history(editor, 'undo')).toBe(true)
  await expect(bold).toHaveText('Corp')

  await bar.getByRole('button', { name: 'Replace all' }).click()
  await expect(editor).toContainText(`Globex ${token}`)
  await expect(bar).toContainText('No results')
  // The chip still shows its value.
  await expect(editor).toContainText('Acme Corp')

  expect(await history(editor, 'undo')).toBe(true)
  await expect.poll(() => editor.innerText()).toBe(before)
  expect(await history(editor, 'redo')).toBe(true)
  await expectSavedToDisk(`Globex ${token}`)

  await bar.getByLabel('Replace with').press('Escape')
  await expect(bar).toHaveCount(0)
})

test('the ribbon opens the row, which is off when suggesting or viewing', async ({ page }) => {
  const editor = await newTextDocument(page)
  await typeKeys(page, 'Acme')

  await page.getByTitle('Replace', { exact: true }).click()
  const bar = findBar(page)
  const field = bar.getByLabel('Replace with')
  const all = bar.getByRole('button', { name: 'Replace all' })
  await expect(field).toBeEnabled()
  await expect(bar.getByPlaceholder('Find', { exact: true })).toBeFocused()
  await typeKeys(page, 'Acme')
  await expect(bar).toContainText('1 / 1')

  const pickMode = async (from: string, to: string): Promise<void> => {
    await page.getByRole('button', { name: `Mode: ${from}` }).click()
    await page.getByRole('menuitemradio', { name: to }).click()
    await expect(page.getByRole('button', { name: `Mode: ${to}` })).toBeVisible()
  }
  await pickMode('Editing', 'Suggesting')
  await expect(all).toBeDisabled()
  await expect(field).toBeDisabled()
  await expect(bar).toContainText('Replace is off in Suggesting mode.')
  await pickMode('Suggesting', 'Viewing')
  await expect(all).toBeDisabled()
  await expect(bar).toContainText('Replace is off in Viewing mode.')
  await pickMode('Viewing', 'Editing')
  await expect(all).toBeEnabled()

  await field.fill('Globex')
  await all.click()
  await expect(editor).toHaveText('Globex')
})
