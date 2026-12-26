/**
 * Opening an .xlsx that is on the drive never ends in a silent empty grid
 * (dynadoc#131).
 *
 * Guards:
 *   - a workbook whose cells the import cannot read (valid XML with every tag
 *     prefixed, as some exporters write it) shows an error, in the viewer and
 *     after "Convert to Dynadoc". It used to show an empty grid, which the next
 *     save would have written over the data;
 *   - "Convert to Dynadoc" imports the file as it is on the drive now, even
 *     when it changed there after it was first read, and even when the sheet
 *     editor takes longer to load than the 12 seconds the import used to wait.
 *     The imported cells are saved with the new document.
 *
 * The stub has no upload endpoint, so the test plays the bridge's part, as in
 * xlsx-import.spec.ts: it writes the file on the stub's drive and answers with
 * its path.
 */
import { test, expect } from './support/fixtures'
import type { Page } from '@playwright/test'
import { expectOpenDocumentPersisted, openApp, uniqueToken } from './support/app'
import { STUB_ROOT } from './support/env'
import { selectCell, sheetCanvas, waitForSheet } from './support/sheet'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import ExcelJS from 'exceljs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

async function workbook(value: string, sheet = 'Budget'): Promise<Buffer> {
  const book = new ExcelJS.Workbook()
  book.addWorksheet(sheet).getCell('A1').value = value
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

/** Imports a file from the dashboard into the viewer; returns it on the drive. */
async function openInSpreadsheet(page: Page, bytes: Buffer): Promise<string> {
  let onDrive = ''
  await page.route(/\/fs\/(public\/)?upload\?/, async (route) => {
    const remote = new URL(route.request().url()).searchParams.get('path') || ''
    onDrive = path.join(STUB_ROOT, remote)
    mkdirSync(path.dirname(onDrive), { recursive: true })
    writeFileSync(onDrive, bytes)
    await route.fulfill({ json: { path: remote } })
  })
  await openApp(page)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Import a file' }).click()
  await (
    await chooser
  ).setFiles({
    name: `open-${uniqueToken()}.xlsx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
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

test('"Convert to Dynadoc" shows the file as it is on the drive, however slow the editor loads', async ({
  page,
  guard
}) => {
  test.setTimeout(180_000)
  guard.allowPageError(
    /channel \\?"dialog:saveFile\\?" is not implemented/,
    'once the import is done, Convert asks where to save the document; the stub has no save dialog'
  )
  const onDrive = await openInSpreadsheet(page, await workbook('before'))
  await waitForSheet(page)
  await expectOpenDocumentPersisted()

  // After a reload the picked file is no longer in memory: only the drive has it.
  await page.reload()
  await waitForSheet(page)
  const value = uniqueToken()
  writeFileSync(onDrive, await workbook(value, 'Updated'))

  await page.route(/ReactSpreadsheetEditor/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 14_000))
    await route.continue()
  })
  await convertToDynadoc(page)

  await expect(page.locator('.luckysheet-sheets-item-name').filter({ visible: true })).toHaveText(
    ['Updated'],
    { timeout: 90_000 }
  )
  await expect(page.getByText('Spreadsheet not imported')).toHaveCount(0)
  await selectCell(page, 'A1')
  await expect(page.locator('.fortune-fx-input').filter({ visible: true }).first()).toHaveText(
    value
  )
  await expect
    .poll(() => savedInASheet(value), {
      message: 'the imported cells are in a sheet file on the drive',
      timeout: 30_000
    })
    .toBe(true)
})
