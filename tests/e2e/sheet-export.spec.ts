/**
 * Exporting a spreadsheet from the File menu.
 *
 * Guards:
 *   - the export takes the sheet of the tab in front. It took the last sheet
 *     loaded or clicked: after a change of tab without a click in the grid, the
 *     file was that of another document;
 *   - CSV can be chosen for the current sheet of a workbook with several sheets;
 *   - a document without a sheet does not offer the export;
 *   - the status bar writes a large number in digits, not as "123万4567".
 *
 * A browser has no save dialog: the file comes as a download.
 */
import { test, expect } from './support/fixtures'
import type { Page } from '@playwright/test'
import { createFromDashboard, openApp, switchToTab } from './support/app'
import { enterCell, selectCell, statArea, waitForSheet } from './support/sheet'

async function openExportMenu(page: Page): Promise<void> {
  await page.getByTitle('File', { exact: true }).filter({ visible: true }).first().click()
  await page
    .getByRole('navigation', { name: 'File' })
    .getByRole('button', { name: 'Export' })
    .click()
}

const excelEntry = (page: Page) =>
  page
    .getByRole('button', { name: /Excel \(\.xlsx\)/ })
    .filter({ visible: true })
    .last()

test('the export takes the sheet of the tab in front', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await page.getByRole('button', { name: 'New sheet' }).first().click()
  await expect(page.locator('.luckysheet-sheets-item-name').filter({ visible: true })).toHaveCount(
    2
  )

  await page.getByRole('button', { name: 'Home' }).first().click()
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await selectCell(page, 'B2')

  // Back to the first one, without a click in its grid.
  await switchToTab(page, 0)
  await waitForSheet(page)
  await openExportMenu(page)
  await excelEntry(page).click()
  const dialog = page.getByRole('dialog', { name: 'Export Spreadsheet' })
  await expect(dialog).toContainText('2 sheet(s)')

  const confirm = dialog.getByRole('button', { name: 'Export', exact: true })
  await dialog.getByRole('button', { name: 'CSV', exact: true }).click()
  await expect(confirm, 'CSV for the current sheet').toBeEnabled()
  await dialog.getByRole('button', { name: 'All sheets' }).click()
  await expect(confirm, 'CSV for all the sheets').toBeDisabled()
  await dialog.getByRole('button', { name: 'Selected' }).click()
  await expect(confirm, 'CSV for two ticked sheets').toBeDisabled()
  await dialog.getByRole('checkbox').first().uncheck()
  await expect(confirm, 'CSV for one ticked sheet').toBeEnabled()
  const download = page.waitForEvent('download')
  await confirm.click()
  expect((await download).suggestedFilename()).toMatch(/\.csv$/)
})

test('a text document in front does not export the sheet of another tab', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await page.getByRole('button', { name: 'Home' }).first().click()
  await createFromDashboard(page, 'Document')
  await expect(
    page.locator('.tiptap.ProseMirror[contenteditable="true"]').filter({ visible: true }).first()
  ).toBeVisible()
  await openExportMenu(page)
  await expect(excelEntry(page)).toBeDisabled()
})

test('the status bar writes a large number in digits', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await enterCell(page, 'B2', '1234567')
  await selectCell(page, 'B2')
  await expect(statArea(page)).toContainText('Sum: 1234567')
})
