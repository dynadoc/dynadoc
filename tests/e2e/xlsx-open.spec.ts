/**
 * Opening an .xlsx that is on the drive never ends in a silent empty grid
 * (dynadoc#131).
 *
 * Guards:
 *   - a workbook whose cells the import cannot read (valid XML with every tag
 *     prefixed, as some exporters write it) shows an error, in the viewer and
 *     after "Convert to Dynadoc". It used to show an empty grid, and nothing
 *     said that the cells had not been read;
 *   - "Convert to Dynadoc" imports the file as it is on the drive, with what the
 *     viewer saved there after the file was picked, even when the sheet editor
 *     takes longer to load than the 12 seconds the import used to wait. The
 *     imported cells are saved with the new document. The picked file, still in
 *     memory, only serves when the drive cannot give it;
 *   - an .xls, converted by SheetJS first, shows its cells (dynadoc#135).
 *
 * The stub has no upload endpoint, so the test plays the bridge's part, as in
 * xlsx-import.spec.ts: it writes the file on the stub's drive and answers with
 * its path.
 */
import { test, expect, type Guard } from './support/fixtures'
import type { Locator, Page } from '@playwright/test'
import { openApp, uniqueToken } from './support/app'
import { STUB_ROOT } from './support/env'
import { enterCell, selectCell, sheetCanvas, waitForSheet } from './support/sheet'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import ExcelJS from 'exceljs'
import * as XLSX from 'xlsx'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

async function workbook(value: string): Promise<Buffer> {
  const book = new ExcelJS.Workbook()
  book.addWorksheet('Budget').getCell('A1').value = value
  return Buffer.from(await book.xlsx.writeBuffer())
}

/** The same workbook with "<x:row>" for "<row>" in its worksheets. */
function withPrefixedTags(bytes: Buffer): Buffer {
  const parts = unzipSync(new Uint8Array(bytes))
  for (const name of Object.keys(parts)) {
    if (!name.startsWith('xl/worksheets/sheet')) continue
    const xml = strFromU8(parts[name])
      .replace(/<(\/?)([A-Za-z])/g, '<$1x:$2')
      .replace('xmlns="', 'xmlns:x="')
    parts[name] = strToU8(xml)
  }
  return Buffer.from(zipSync(parts))
}

/** The text of a cell of the first sheet of the file on the drive. */
async function cellOnDrive(file: string, address: string): Promise<string> {
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(readFileSync(file))
  return book.worksheets[0].getCell(address).text
}

// The stub refuses file watching by design, but the browser can drop the text of
// that refusal (the app closes the stream on the error), and the guard cannot
// tell it from a real failure then. So the call ends in the browser; the guard
// still checks every other one.
test.beforeEach(async ({ page }) => {
  await page.route(/\/api\/ipc\/watch\?/, (route) => route.abort('aborted'))
})

/** Imports a file from the dashboard into the viewer; returns it on the drive. */
async function openInSpreadsheet(page: Page, bytes: Buffer, ext = 'xlsx'): Promise<string> {
  let onDrive = ''
  await page.route(/\/fs\/(public\/)?upload\?/, async (route) => {
    const remote = new URL(route.request().url()).searchParams.get('path') || ''
    onDrive = path.join(STUB_ROOT, remote)
    mkdirSync(path.dirname(onDrive), { recursive: true })
    writeFileSync(onDrive, bytes)
    await route.fulfill({ json: { path: remote } })
  })
  // Without openApp()'s usual reload: it loses the text of the refusals in
  // flight, and the guard can then not tell them from real failures.
  await openApp(page, { firstVisitOnly: true })
  await page.waitForFunction(() => Boolean(localStorage.getItem('ddoc.access_token')))
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Import a file' }).click()
  await (
    await chooser
  ).setFiles({
    name: `open-${uniqueToken()}.${ext}`,
    mimeType:
      ext === 'xls'
        ? 'application/vnd.ms-excel'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: bytes
  })
  await page.getByRole('button', { name: 'Open in Spreadsheet' }).click()
  return onDrive
}

/** Whether a sheet data file on the drive (.../sheet/<name>.json) holds the text. */
function savedInASheet(text: string): boolean {
  return readdirSync(STUB_ROOT, { recursive: true, encoding: 'utf8' })
    .filter((name) => /[\\/]sheet[\\/][^\\/]+\.json$/.test(name))
    .some((name) => readFileSync(path.join(STUB_ROOT, name)).includes(text))
}

async function convertToDynadoc(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Convert to Dynadoc' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Convert', exact: true }).click()
}

test('an .xlsx whose cells cannot be read shows an error, not an empty grid', async ({
  page,
  guard
}) => {
  guard.allowConsoleError(
    /^\[Spreadsheet(Viewer|Import)\].*/,
    'the import names the step that failed, which is what this test is about'
  )
  const bytes = withPrefixedTags(await workbook('rent'))
  const onDrive = await openInSpreadsheet(page, bytes)
  await expect(page.getByText('Failed to parse the Excel file.')).toBeVisible({ timeout: 60_000 })
  await expect(sheetCanvas(page)).toHaveCount(0)

  await convertToDynadoc(page)
  const alert = page.getByRole('dialog').filter({ hasText: 'Spreadsheet not imported' })
  await expect(alert).toBeVisible({ timeout: 60_000 })
  await expect(alert).toContainText('the file could not be read or converted')
  expect(readFileSync(onDrive).equals(bytes), 'the file is left as it was').toBe(true)
})

/** The save dialog Convert opens once the import is done, which the stub does not have. */
function allowMissingSaveDialog(guard: Guard): void {
  guard.allowPageError(
    /channel \\?"dialog:saveFile\\?" is not implemented/,
    'once the import is done, Convert asks where to save the document; the stub has no save dialog'
  )
}

/** The tabs of the new document's sheet, not those of the viewer behind it. */
function newSheetTabs(page: Page): Locator {
  return page
    .locator('react-spreadsheet-editor .luckysheet-sheets-item-name')
    .filter({ visible: true })
}

function formulaBar(page: Page): Locator {
  return page.locator('.fortune-fx-input').filter({ visible: true }).first()
}

test('"Convert to Dynadoc" keeps what the viewer saved, however slow the editor loads', async ({
  page,
  guard
}) => {
  test.setTimeout(180_000)
  allowMissingSaveDialog(guard)
  const onDrive = await openInSpreadsheet(page, await workbook('before'))
  await waitForSheet(page)
  const value = uniqueToken()
  await enterCell(page, 'D4', value)
  await expect
    .poll(() => cellOnDrive(onDrive, 'D4'), {
      message: 'the viewer saved the edit on the drive',
      timeout: 30_000
    })
    .toBe(value)

  // No reload: the file as it was picked is still in memory.
  await page.route(/ReactSpreadsheetEditor/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 14_000))
    await route.continue()
  })
  await convertToDynadoc(page)

  await expect(newSheetTabs(page)).toHaveText(['Budget'], { timeout: 90_000 })
  await expect(page.getByText('Spreadsheet not imported')).toHaveCount(0)
  await selectCell(page, 'D4')
  await expect(formulaBar(page)).toHaveText(value)
  await selectCell(page, 'A1')
  await expect(formulaBar(page)).toHaveText('before')
  await expect
    .poll(() => savedInASheet(value), {
      message: 'the imported cells are in a sheet file on the drive',
      timeout: 30_000
    })
    .toBe(true)
})

test('"Convert to Dynadoc" uses the picked file when the drive no longer has it', async ({
  page,
  guard
}) => {
  allowMissingSaveDialog(guard)
  guard.allowStubFailure('fs:serveAsset', /\.xlsx$/, /ENOENT/, 'the test removes the file')
  guard.allowConsoleError(/^readAssetBlob failed/, 'the test removes the file')
  const onDrive = await openInSpreadsheet(page, await workbook('picked'))
  await waitForSheet(page)
  rmSync(onDrive)
  await convertToDynadoc(page)
  await expect(newSheetTabs(page)).toHaveText(['Budget'], { timeout: 90_000 })
  // A1 is selected from the start, and the formula bar only follows a change.
  await selectCell(page, 'B2')
  await selectCell(page, 'A1')
  await expect(formulaBar(page)).toHaveText('picked')
})

test('an .xls shows its sheets and its cells', async ({ page }) => {
  const book = XLSX.utils.book_new()
  const budget = [['rent', 42]]
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(budget), 'Budget')
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[7]]), 'Notes')
  const bytes = XLSX.write(book, { type: 'buffer', bookType: 'biff8' }) as Buffer
  await openInSpreadsheet(page, bytes, 'xls')
  await waitForSheet(page)
  await expect(page.locator('.luckysheet-sheets-item-name').filter({ visible: true })).toHaveText([
    'Budget',
    'Notes'
  ])
  await selectCell(page, 'A1')
  await expect(formulaBar(page)).toHaveText('rent')
  await selectCell(page, 'B1')
  await expect(formulaBar(page)).toHaveText('42')
})
