/**
 * A maximum set in the "Document limits" pane is applied while typing.
 *
 * Guards dynadoc#245: the pane saved the limits, but nothing applied them. The
 * rules themselves are covered case by case in tests/smoke/document-limits.test.mjs.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import {
  expectSavedToDisk,
  newTextDocument,
  textEditor,
  typeKeys,
  uniqueToken
} from './support/app'

async function openLimits(page: Page): Promise<Locator> {
  // The sidebar starts closed, and is remembered.
  const show = page.getByRole('button', { name: 'Show right sidebar' })
  if (await show.isVisible()) await show.click()
  await page.getByRole('button', { name: 'Editing Limitation Manager' }).first().click()
  const pane = page.locator('#limitation-manager-pane')
  await expect(pane.getByText('Document limits')).toBeVisible()
  return pane
}

/** The "Max Threshold" box of one kind. */
const maximum = (pane: Locator, kind: string): Locator =>
  pane
    .locator('.group')
    .filter({ has: pane.page().getByText(kind, { exact: true }) })
    .getByRole('spinbutton')
    .nth(1)

test('a word limit stops the typing, is kept after a reload, and can be removed', async ({
  page
}) => {
  const editor = await newTextDocument(page)
  const word = uniqueToken()
  await typeKeys(page, `${word} two`)

  let pane = await openLimits(page)
  await expect(pane.locator('.grid').first()).toContainText('2')
  await maximum(pane, 'Words').fill('4')
  await editor.click()
  await page.keyboard.press('ControlOrMeta+End')
  await typeKeys(page, ' three four five six')
  await expect(editor).toContainText(`${word} two three four`)
  await expect(editor).not.toContainText('five')
  await expect(page.getByText('Limit reached: Words (max 4)')).toHaveCount(1)
  await expectSavedToDisk(`${word} two three four`)

  await page.reload()
  const again = textEditor(page)
  await expect(again).toContainText(`${word} two three four`, { timeout: 60_000 })
  await again.click()
  await page.keyboard.press('ControlOrMeta+End')
  await typeKeys(page, ' five')
  await expect(page.getByText('Limit reached: Words (max 4)')).toHaveCount(1)
  await expect(again).not.toContainText('five')

  if (!(await page.locator('#limitation-manager-pane').getByText('Document limits').isVisible())) {
    await openLimits(page)
  }
  pane = page.locator('#limitation-manager-pane')
  await expect(maximum(pane, 'Words')).toHaveValue('4')
  await maximum(pane, 'Words').fill('')
  await again.click()
  await page.keyboard.press('ControlOrMeta+End')
  await typeKeys(page, ' five')
  await expect(again).toContainText('five')
})
