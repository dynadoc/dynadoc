/**
 * An imported .xlsx shows its cells (dynadoc#131).
 *
 * "Replace all worksheets", which is also what "Convert to Dynadoc" does when
 * an .xlsx is opened, handed the imported sheets to the grid under their own
 * ids. fortune-sheet's updateSheet only replaces a sheet whose id it knows, so
 * the imported sheets were appended as extra tabs and the empty first sheet
 * stayed the visible one: an empty grid, no error. Reopening showed the data
 * because the saved snapshot then made an imported sheet active.
 *
 * Guards: after an import with "Replace all worksheets", the workbook has
 * exactly the imported sheets, the first one in front, and the cells hold the
 * imported values.
 *
 * Also here, as it needs a sheet inside a text document: a right-click on the
 * frame of the sheet shows the in-app layout menu (#148), and one on a cell
 * still shows the grid's own menu, alone.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import * as XLSX from 'xlsx'
import type { Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import { newTextDocument } from './support/app'
import { STUB_ROOT } from './support/env'
import { nameBox, selectCell, sheetCanvas, waitForSheet } from './support/sheet'

/** A small workbook made for the test: two sheets, values only. */
function workbookFile(): { name: string; mimeType: string; buffer: Buffer } {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet([
      ['Item', 'Amount'],
      ['rent', 42],
      ['food', 8]
    ]),
    'Budget'
  )
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[7]]), 'Notes')
  return {
    name: 'budget.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer
  }
}

function sheetTabs(page: Page): ReturnType<Page['locator']> {
  return page.locator('.luckysheet-sheets-item-name')
}

/**
 * The stub has no upload channel (multipart uploads are refused by name, and
 * the legacy `/fs/upload` is not served), so the picked file would never
 * reach the app. Do what the bridge does with the legacy upload: put the file
 * on the drive, where the importer reads it, and answer with the path.
 */
async function acceptUploads(page: Page): Promise<void> {
  await page.route('**/fs/upload?**', async (route) => {
    const uploadPath = new URL(route.request().url()).searchParams.get('path') || ''
    const bytes = route.request().postDataBuffer()
    if (!bytes) throw new Error('the upload has no body')
    const onDrive = path.join(STUB_ROOT, uploadPath)
    mkdirSync(path.dirname(onDrive), { recursive: true })
    writeFileSync(onDrive, bytes)
    await route.fulfill({ status: 200, json: { path: uploadPath } })
  })
}

test('an .xlsx inserted with "Replace all worksheets" shows its cells', async ({ page }) => {
  await acceptUploads(page)
  await newTextDocument(page)

  await page.getByRole('button', { name: 'Insert', exact: true }).first().click()
  // The label opens the Worksheet menu; the icon next to it inserts an empty one.
  await page.getByText('Worksheet', { exact: true }).first().click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByText('Insert existing Excel Worksheet').click()
  await (await chooser).setFiles(workbookFile())

  const modal = page.getByRole('dialog', { name: 'Import Spreadsheet' })
  await expect(modal).toBeVisible()
  await modal.getByRole('button', { name: 'Replace all worksheets' }).click()
  await modal.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(modal).toBeHidden()
  await waitForSheet(page)
  // Imported sheets come with a complete selection (#134).
  await expect(nameBox(page)).toHaveText('A1')

  // Exactly the imported sheets, the first one in front.
  await expect(sheetTabs(page)).toHaveText(['Budget', 'Notes'])
  await expect(page.locator('.luckysheet-sheets-item-active')).toContainText('Budget')

  // The visible grid holds the imported values, read back through the formula
  // bar of each selected cell.
  const formulaBar = page.locator('.fortune-fx-input').first()
  await selectCell(page, 'B2')
  await expect(formulaBar).toHaveText('42')
  await selectCell(page, 'A3')
  await expect(formulaBar).toHaveText('food')

  // The second sheet came in too.
  await sheetTabs(page).filter({ hasText: 'Notes' }).click()
  // The second imported sheet starts on A1 too, not "A1:NaN" (#134).
  await expect(nameBox(page)).toHaveText('A1')
  // The tabs sit under the grid: bring its top back into view.
  await sheetCanvas(page).evaluate((canvas) => canvas.scrollIntoView({ block: 'start' }))
  await selectCell(page, 'A1')
  await expect(formulaBar).toHaveText('7')
})

test('a sheet in a document shows its menu on the frame, the grid keeps its own (#148)', async ({
  page
}) => {
  await newTextDocument(page)
  await page.getByRole('button', { name: 'Insert', exact: true }).first().click()
  // The label opens the Worksheet menu; its first entry inserts an empty one.
  await page.getByText('Worksheet', { exact: true }).first().click()
  await page.getByText('Insert New Excel Worksheet').click()
  await expect(sheetCanvas(page)).toBeVisible({ timeout: 60_000 })
  const menu = page.locator('.context-menu-root')
  const gridMenu = page.locator('.fortune-context-menu').filter({ visible: true })

  // The sheet's own toolbar, over the grid, belongs to the frame.
  await page.locator('.spreadsheet-node-view').hover()
  await page.getByTitle('Delete spreadsheet').click({ button: 'right' })
  await expect(menu).toHaveCount(1)
  await expect(menu.getByText('Full width', { exact: true })).toBeVisible()
  await expect(gridMenu).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)

  const box = await sheetCanvas(page).boundingBox()
  if (!box) throw new Error('the grid has no box')
  await page.mouse.click(box.x + 200, box.y + 150, { button: 'right' })
  await expect(gridMenu).toHaveCount(1)
  await expect(menu).toHaveCount(0)
})
