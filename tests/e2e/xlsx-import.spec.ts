/**
 * An .xlsx imported from the dashboard and opened in the spreadsheet viewer.
 *
 * Guards (#141, #143):
 *   - a formula that uses a defined name (`=B1*TauxTVA`) computes in the app:
 *     changing B1 recalculates it, where fortune-sheet alone has no names and
 *     gives #NAME?;
 *   - the import report appears and counts what was kept, approximated and
 *     lost (here a chart, added to the package by hand);
 *   - the viewer's first save asks before it overwrites a file that lost
 *     items; "Keep the original" leaves the file on the drive unchanged and
 *     says the changes are not saved; "Save over the original" then writes the
 *     file, and "Save a copy" writes a copy next to it and leaves the original,
 *     both with the formula and the defined name back in Excel form;
 *   - File > Import report shows the report again after it was closed: in the
 *     viewer, and in a document, where it is stored apart from the sheets
 *     (a published link would take it for one) and is still there after a
 *     reload, until the sheet is deleted. A file that came through as it was shows no
 *     panel, and its report is in the menu too.
 *
 * The workbook is built here with exceljs, never a real file. The stub has no
 * upload endpoint (multipart is refused by design and /fs/upload does not
 * exist), so the test plays the bridge's part of the upload: it writes the
 * file where the client asked for it on the stub's drive and answers with
 * that path. Everything after that (the open, the import, the save) is the
 * app against the stub as usual.
 */
import { test, expect } from './support/fixtures'
import type { Locator, Page } from '@playwright/test'
import { expectOpenDocumentPersisted, newTextDocument, openApp, uniqueToken } from './support/app'
import { STUB_ROOT } from './support/env'
import { enterCell, expectCellSum, waitForSheet } from './support/sheet'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import ExcelJS from 'exceljs'
import { strToU8, unzipSync, zipSync } from 'fflate'

async function fixture(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Données')
  sheet.getCell('B1').value = 100
  sheet.getCell('B2').value = 0.2
  sheet.getCell('B3').value = { formula: 'B1*TauxTVA', result: 20 }
  workbook.definedNames.add("'Données'!$B$2", 'TauxTVA')
  const parts = unzipSync(new Uint8Array(await workbook.xlsx.writeBuffer()))
  parts['xl/charts/chart1.xml'] = strToU8('<c:chartSpace xmlns:c="c"/>')
  return Buffer.from(zipSync(parts))
}

const sha = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex')

/** B1 and B3 of the first sheet, and the defined names, of the file on the drive. */
async function readBack(file: string): Promise<{ b1: unknown; b3: string; names: string[] }> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(readFileSync(file))
  const sheet = workbook.worksheets[0]
  return {
    b1: sheet.getCell('B1').value,
    b3: sheet.getCell('B3').formula,
    names: workbook.definedNames.model.map((n: { name: string }) => n.name)
  }
}

/**
 * Imports the fixture from the dashboard into the viewer, checks the report,
 * types 200 in B1 and answers "Keep the original". Returns the file on the
 * drive, its hash before any save, and the paused bar.
 */
async function importAndKeepOriginal(
  page: Page
): Promise<{ name: string; onDrive: string; before: string; paused: Locator }> {
  const name = `fidelity-${uniqueToken()}.xlsx`
  const bytes = await fixture()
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
    name,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: bytes
  })
  await page.getByRole('button', { name: 'Open in Spreadsheet' }).click()
  await waitForSheet(page)
  const before = sha(onDrive)

  const report = page.getByRole('status', { name: 'Import report' })
  await expect(report).toBeVisible({ timeout: 30_000 })
  await expect(report).toContainText(`Imported ${name}, with differences`)
  await expect(report).toContainText('Formulas: 1 kept')
  await expect(report).toContainText('Defined names: 1 approximated')
  await expect(report).toContainText('Charts: 1 lost')
  await report.getByRole('button', { name: 'Close' }).click()
  await expect(report).toBeHidden()

  // fortune-excel brings the cached values in as text (see #132), so the
  // status area cannot sum them yet; the recalculated result is a number.
  await enterCell(page, 'B1', '200')

  const confirm = page.getByRole('dialog').filter({ hasText: 'Save over the original file?' })
  await expect(confirm).toBeVisible()
  await expect(confirm).toContainText('Charts: 1')
  await confirm.getByRole('button', { name: 'Keep the original' }).click()
  await expect(confirm).toBeHidden()
  const paused = page.getByRole('alert').filter({ hasText: `Changes are not saved to ${name}` })
  await expect(paused).toBeVisible()

  await expectCellSum(page, 'B3', '40')
  expect(sha(onDrive), 'the original file is left as it was').toBe(before)
  return { name, onDrive, before, paused }
}

const reportPanel = (page: Page): Locator => page.getByRole('status', { name: 'Import report' })

async function openReportFromFileMenu(page: Page): Promise<Locator> {
  await page.getByTitle('File', { exact: true }).click()
  await page.getByRole('button', { name: 'Import report' }).click()
  await expect(reportPanel(page)).toBeVisible()
  return reportPanel(page)
}

/** Creates a text document and inserts a workbook in it, as a sheet. */
async function insertInDocument(page: Page, name: string, buffer: Buffer): Promise<void> {
  // The picked file stays in memory under the path the bridge would answer.
  await page.route('**/fs/upload?**', async (route) => {
    const remote = new URL(route.request().url()).searchParams.get('path') || ''
    await route.fulfill({ json: { path: remote } })
  })
  await newTextDocument(page)
  await page.getByRole('button', { name: 'Insert', exact: true }).first().click()
  await page.getByText('Worksheet', { exact: true }).first().click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByText('Insert existing Excel Worksheet').click()
  await (
    await chooser
  ).setFiles({
    name,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer
  })
  const modal = page.getByRole('dialog', { name: 'Import Spreadsheet' })
  await modal.getByRole('button', { name: 'Replace all worksheets' }).click()
  await modal.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(modal).toBeHidden()
  await waitForSheet(page)
}

/** The stored reports files on the drive that mention `name`. */
function storedReports(name: string): string[] {
  return readdirSync(STUB_ROOT, { recursive: true, encoding: 'utf8' }).filter(
    (file) =>
      path.basename(path.dirname(file)) === 'import-report' &&
      readFileSync(path.join(STUB_ROOT, file), 'utf8').includes(name)
  )
}

test('the report of a sheet in a document is stored with it and opens again after a reload', async ({
  page,
  guard
}) => {
  const name = `stored-${uniqueToken()}.xlsx`
  await insertInDocument(page, name, await fixture())
  await expect(reportPanel(page)).toContainText('Charts: 1 lost')
  await reportPanel(page).getByRole('button', { name: 'Close' }).click()
  const files = storedReports(name)
  expect(files).toHaveLength(1)
  const sheetFolder = path.join(STUB_ROOT, path.dirname(files[0]), '..', 'sheet')
  expect(
    readdirSync(sheetFolder).filter((file) =>
      readFileSync(path.join(sheetFolder, file), 'utf8').startsWith('[')
    ),
    'no report among the sheets'
  ).toEqual([])
  await expectOpenDocumentPersisted()

  // The guard cannot read an answer that lands during a reload, and reports it:
  // reload once the app has made no call for two seconds.
  let calls = -1
  await expect
    .poll(
      () => {
        const before = calls
        calls = guard.stubCalls.length
        return calls === before
      },
      { message: 'the app is done calling the bridge', intervals: [2_000], timeout: 30_000 }
    )
    .toBe(true)
  await page.reload()
  await waitForSheet(page)
  await expect(reportPanel(page)).toHaveCount(0)
  const report = await openReportFromFileMenu(page)
  await expect(report).toContainText(`Imported ${name}, with differences`)
  await expect(report).toContainText('Defined names: 1 approximated')
  await expect(report).toContainText('Charts: 1 lost')
})

test('a file that came through as it was shows no panel, and its report is in the File menu', async ({
  page
}) => {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Data')
  sheet.getCell('A1').value = 2
  sheet.getCell('A2').value = { formula: 'A1*2', result: 4 }
  const name = `clean-${uniqueToken()}.xlsx`
  await insertInDocument(page, name, Buffer.from(await workbook.xlsx.writeBuffer()))
  await expect.poll(() => storedReports(name).length).toBe(1)
  await expect(reportPanel(page)).toHaveCount(0)

  const report = await openReportFromFileMenu(page)
  await expect(report.getByRole('heading')).toHaveText(`Imported ${name}`)
  await expect(report.getByRole('listitem')).toHaveText(['Formulas: 1 kept'])
  await report.getByRole('button', { name: 'Close' }).click()

  // Deleting the sheet takes its report out of the menu, and an empty sheet
  // inserted next does not bring it back. The app asks in two dialogs, then shows the second
  // one again once the sheet is gone.
  await page.locator('.spreadsheet-node-view').hover()
  await page.getByTitle('Delete spreadsheet').click()
  await page
    .getByRole('dialog')
    .filter({ hasText: 'Remove this spreadsheet from the document?' })
    .getByRole('button', { name: 'Delete' })
    .click()
  const warning = page.getByRole('dialog', { name: 'Delete embedded content?' })
  await warning.getByRole('button', { name: 'Delete' }).click()
  await expect(page.locator('.spreadsheet-node-view')).toHaveCount(0)
  await warning.getByRole('button', { name: 'Cancel' }).click()
  await expect(warning).toBeHidden()
  await page.getByText('Worksheet', { exact: true }).first().click()
  await page.getByText('Insert New Excel Worksheet').click()
  await waitForSheet(page)
  await page.getByTitle('File', { exact: true }).click()
  await expect(page.getByRole('button', { name: 'Document Properties' })).toBeVisible()
  // The entry shows up a moment after the menu when there is a report.
  await page.waitForTimeout(2_000)
  await expect(page.getByRole('button', { name: 'Import report' })).toHaveCount(0)
})

test('an .xlsx computes its defined names, reports what it lost and asks before overwriting', async ({
  page
}) => {
  const { paused } = await importAndKeepOriginal(page)
  await expect(paused.getByRole('button', { name: 'Save a copy' })).toBeVisible()
  await expect(paused.getByRole('button', { name: 'Save over the original' })).toBeVisible()
  await expect(await openReportFromFileMenu(page)).toContainText('Charts: 1 lost')
})

test('"Save over the original" writes the file, with the formula and the name as Excel wrote them', async ({
  page
}) => {
  const { onDrive, before, paused } = await importAndKeepOriginal(page)
  await paused.getByRole('button', { name: 'Save over the original' }).click()
  await expect(paused).toBeHidden()
  await expect.poll(() => sha(onDrive), { timeout: 15_000 }).not.toBe(before)
  const saved = await readBack(onDrive)
  expect(Number(saved.b1)).toBe(200)
  expect(saved.b3).toBe('B1*TauxTVA')
  expect(saved.names).toContain('TauxTVA')
})

test('"Save a copy" writes a copy next to the file and leaves the original', async ({ page }) => {
  const { name, onDrive, before, paused } = await importAndKeepOriginal(page)
  const copy = path.join(path.dirname(onDrive), name.replace(/\.xlsx$/, ' (copy).xlsx'))
  await paused.getByRole('button', { name: 'Save a copy' }).click()
  await expect(paused).toBeHidden()
  await expect(page.getByRole('status').filter({ hasText: 'Saving to' })).toContainText(
    `${path.basename(copy)}; ${name} is left as it was`
  )
  await expect.poll(() => existsSync(copy), { timeout: 15_000 }).toBe(true)
  await expect.poll(async () => Number((await readBack(copy)).b1), { timeout: 15_000 }).toBe(200)
  const saved = await readBack(copy)
  expect(saved.b3).toBe('B1*TauxTVA')
  expect(saved.names).toContain('TauxTVA')
  expect(sha(onDrive), 'the original file is left as it was').toBe(before)
})
