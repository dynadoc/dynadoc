/**
 * An .xlsx imported from the dashboard and opened in the spreadsheet viewer.
 *
 * Guards (#141, #143):
 *   - a formula that uses a defined name (`=B1*TauxTVA`) computes in the app:
 *     changing B1 recalculates it, where fortune-sheet alone has no names and
 *     gives #NAME?;
 *   - the formula bar and the cell editor show `=B1*TauxTVA`, and a formula
 *     typed or edited with the name computes and is saved with the name, in the
 *     viewer and in a sheet of a document;
 *   - a formula with a name still being typed when a sheet is added is computed
 *     in its own sheet, and the new sheet is empty;
 *   - undoing an added sheet, which makes the grid draw its inputs anew, keeps
 *     the names shown and saved;
 *   - the import report appears and counts what was kept, approximated and
 *     lost (here a chart, added to the package by hand);
 *   - the viewer's first save asks before it overwrites a file that lost
 *     items; "Keep the original" leaves the file on the drive unchanged and
 *     says the changes are not saved; "Save over the original" then writes the
 *     file, and "Save a copy" writes a copy next to it and leaves the original,
 *     both with the formula and the defined name back in Excel form;
 *   - formulas started from the viewer's toolbar (dynadoc#68): after AutoSum or
 *     the function dialog, the caret stays inside the parentheses, so a number
 *     typed or a cell clicked goes there;
 *   - File > Import report shows the report again after it was closed: in the
 *     viewer, and in a document, where it is stored apart from the sheets
 *     (a published link would take it for one) and is still there after a
 *     reload, until the sheet is deleted. A file that came through as it was shows no
 *     panel, and its report is in the menu too.
 *
 * And the viewer draws its sheet again when its tab comes back from behind a
 * spreadsheet document, whose own redraw reaches the hidden viewer too (#171).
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
import {
  createFromDashboard,
  expectOpenDocumentPersisted,
  newTextDocument,
  openApp,
  switchToTab,
  uniqueToken
} from './support/app'
import { STUB_ROOT } from './support/env'
import {
  cellInput,
  enterCell,
  expectCellSum,
  selectCell,
  sheetCanvas,
  waitForSheet
} from './support/sheet'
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

/** B1, B2 and B3 of the first sheet, and the defined names, of the file on the drive. */
async function readBack(
  file: string
): Promise<{ b1: unknown; b2: unknown; b3: string; names: string[] }> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(readFileSync(file))
  const sheet = workbook.worksheets[0]
  return {
    b1: sheet.getCell('B1').value,
    b2: sheet.getCell('B2').value,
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

  // The imported number is a number for the grid (#132).
  await expectCellSum(page, 'B1', '100')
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

async function openInformation(page: Page): Promise<void> {
  await page.getByTitle('File', { exact: true }).click()
  const list = page.getByRole('navigation', { name: 'File' })
  await list.getByRole('button', { name: 'Information' }).click()
  await expect(page.getByRole('heading', { name: 'Information' })).toBeVisible()
}

async function openReportFromFileMenu(page: Page): Promise<Locator> {
  await openInformation(page)
  await page.getByRole('button', { name: 'Import report' }).click()
  await expect(reportPanel(page)).toBeVisible()
  return reportPanel(page)
}

/** The bridge's part of an upload: the import reads the file from the drive. */
async function acceptUploads(page: Page): Promise<void> {
  await page.route('**/fs/upload?**', async (route) => {
    const remote = new URL(route.request().url()).searchParams.get('path') || ''
    const bytes = route.request().postDataBuffer()
    if (!bytes) throw new Error('the upload has no body')
    const onDrive = path.join(STUB_ROOT, remote)
    mkdirSync(path.dirname(onDrive), { recursive: true })
    writeFileSync(onDrive, bytes)
    await route.fulfill({ json: { path: remote } })
  })
}

/** Creates a text document and inserts a workbook in it, as a sheet. */
async function insertInDocument(page: Page, name: string, buffer: Buffer): Promise<void> {
  await acceptUploads(page)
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
  // It asked a second time once the sheet was gone.
  await expect(warning).toBeHidden()
  await page.getByText('Worksheet', { exact: true }).first().click()
  await page.getByText('Insert New Excel Worksheet').click()
  await waitForSheet(page)
  await openInformation(page)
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

const formulaBar = (page: Page): Locator =>
  page.locator('.fortune-fx-input').filter({ visible: true }).first()

/** Selects a cell, checks the bar shows `formula`, and the same in the cell once edited. */
async function editCell(page: Page, address: string, formula: string): Promise<void> {
  await selectCell(page, address)
  await expect(formulaBar(page)).toHaveText(formula)
  await page.keyboard.press('F2')
  await expect(cellInput(page)).toHaveText(formula)
  await page.keyboard.press('End')
}

test('formulas show and take the defined names of the file, and are saved with them', async ({
  page
}) => {
  const { name, onDrive, paused } = await importAndKeepOriginal(page)

  // Opened and left as it was: still the formula of the file.
  await editCell(page, 'B3', '=B1*TauxTVA')
  await page.keyboard.press('Enter')
  await expectCellSum(page, 'B3', '40')

  // Edited, keeping the name.
  await editCell(page, 'B3', '=B1*TauxTVA')
  await page.keyboard.type('*3', { delay: 40 })
  await page.keyboard.press('Enter')
  await expectCellSum(page, 'B3', '120')
  await expect(formulaBar(page)).toHaveText('=B1*TauxTVA*3')

  // Typed in an empty cell; both follow the cell the name stands for.
  await enterCell(page, 'B4', '=TauxTVA*1000')
  await expectCellSum(page, 'B4', '200')
  await expect(formulaBar(page)).toHaveText('=TauxTVA*1000')
  await enterCell(page, 'B2', '0.5')
  await expectCellSum(page, 'B4', '500')
  await expectCellSum(page, 'B3', '300')

  // From the formula bar straight to another cell: the bar shows that cell's.
  await selectCell(page, 'B3')
  await formulaBar(page).click()
  await selectCell(page, 'B4')
  await expect(formulaBar(page)).toHaveText('=TauxTVA*1000')
  await expectCellSum(page, 'B3', '300')

  // Edited in the bar itself.
  await selectCell(page, 'B4')
  await formulaBar(page).click()
  await page.keyboard.press('End')
  await page.keyboard.type('*2', { delay: 40 })
  await page.keyboard.press('Enter')
  await expectCellSum(page, 'B4', '1000')
  await expect(formulaBar(page)).toHaveText('=TauxTVA*1000*2')

  // A value typed over such a formula replaces it. The name comes last here:
  // Enter commits it, and does not pick a function from the list under the cell.
  await enterCell(page, 'B5', '=TauxTVA')
  await expectCellSum(page, 'B5', '0.5')
  await enterCell(page, 'B5', '7')
  await expectCellSum(page, 'B5', '7')
  await expect(formulaBar(page)).toHaveText('7')

  const copy = path.join(path.dirname(onDrive), name.replace(/\.xlsx$/, ' (copy).xlsx'))
  await paused.getByRole('button', { name: 'Save a copy' }).click()
  await expect.poll(() => existsSync(copy), { timeout: 15_000 }).toBe(true)
  await expect.poll(async () => (await readBack(copy)).b3, { timeout: 15_000 }).toBe('B1*TauxTVA*3')
  const saved = new ExcelJS.Workbook()
  await saved.xlsx.load(readFileSync(copy))
  expect(saved.worksheets[0].getCell('B4').formula).toBe('TauxTVA*1000*2')
  expect(saved.worksheets[0].getCell('B5').formula).toBeFalsy()
  expect((await readBack(copy)).names).toContain('TauxTVA')
})

/** Types a formula in B6 and adds a sheet without committing it: it must land in B6. */
async function addSheetWhileTyping(page: Page): Promise<void> {
  const tabs = page.locator('.luckysheet-sheets-item-name').filter({ visible: true })
  const before = await tabs.count()
  await selectCell(page, 'B6')
  await page.keyboard.type('=TauxTVA*70', { delay: 40 })
  await page.getByRole('button', { name: 'New sheet' }).filter({ visible: true }).click()
  await expect(tabs).toHaveCount(before + 1)
  await waitForSheet(page)
  // In a document, the tabs sit under the grid: bring its top back into view.
  const showTop = (): Promise<void> =>
    sheetCanvas(page).evaluate((canvas) => canvas.scrollIntoView({ block: 'start' }))
  await showTop()
  // The new sheet is the one shown, and it is empty.
  await expect(page.locator('.luckysheet-sheets-item-active')).not.toContainText('Données')
  await selectCell(page, 'B6')
  await expect(formulaBar(page)).toHaveText('')
  await tabs.filter({ hasText: 'Données' }).click()
  await showTop()
  await expectCellSum(page, 'B6', '14')
  await expect(formulaBar(page)).toHaveText('=TauxTVA*70')
}

test('adding a sheet while a formula with a name is typed keeps both', async ({ page }) => {
  await importAndKeepOriginal(page)
  await addSheetWhileTyping(page)
})

test('undoing an added sheet keeps the names shown and saved', async ({ page }) => {
  const { name, onDrive, paused } = await importAndKeepOriginal(page)
  const tabs = page.locator('.luckysheet-sheets-item-name').filter({ visible: true })
  await page.getByRole('button', { name: 'New sheet' }).filter({ visible: true }).click()
  await expect(tabs).toHaveCount(2)
  await selectCell(page, 'A1')
  await page.keyboard.press('Control+z')
  await expect(tabs).toHaveCount(1)
  await waitForSheet(page)

  await editCell(page, 'B3', '=B1*TauxTVA')
  await page.keyboard.type('*3', { delay: 40 })
  await page.keyboard.press('Enter')
  await expectCellSum(page, 'B3', '120')
  await expect(formulaBar(page)).toHaveText('=B1*TauxTVA*3')
  await enterCell(page, 'B4', '=TauxTVA*50')
  await expectCellSum(page, 'B4', '10')
  await expect(formulaBar(page)).toHaveText('=TauxTVA*50')

  const copy = path.join(path.dirname(onDrive), name.replace(/\.xlsx$/, ' (copy).xlsx'))
  await paused.getByRole('button', { name: 'Save a copy' }).click()
  await expect.poll(() => existsSync(copy), { timeout: 15_000 }).toBe(true)
  await expect.poll(async () => (await readBack(copy)).b3, { timeout: 15_000 }).toBe('B1*TauxTVA*3')
})

test('a sheet of a document shows and takes the defined names of an imported .xlsx', async ({
  page
}) => {
  await acceptUploads(page)
  await newTextDocument(page)
  await page.getByRole('button', { name: 'Insert', exact: true }).first().click()
  await page.getByText('Worksheet', { exact: true }).first().click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByText('Insert existing Excel Worksheet').click()
  await (
    await chooser
  ).setFiles({
    name: 'names.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await fixture()
  })
  const modal = page.getByRole('dialog', { name: 'Import Spreadsheet' })
  await modal.getByRole('button', { name: 'Replace all worksheets' }).click()
  await modal.getByRole('button', { name: 'Import', exact: true }).click()
  await expect(modal).toBeHidden()
  await waitForSheet(page)
  const report = page.getByRole('status', { name: 'Import report' })
  await report.getByRole('button', { name: 'Close' }).click()

  await selectCell(page, 'B3')
  await expect(formulaBar(page)).toHaveText('=B1*TauxTVA')
  await enterCell(page, 'B4', '=TauxTVA*1000')
  await expectCellSum(page, 'B4', '200')
  await expect(formulaBar(page)).toHaveText('=TauxTVA*1000')
  await addSheetWhileTyping(page)
})

test('"Save over the original" writes the file, with the formula and the name as Excel wrote them', async ({
  page
}) => {
  const { onDrive, before, paused } = await importAndKeepOriginal(page)
  await paused.getByRole('button', { name: 'Save over the original' }).click()
  await expect(paused).toBeHidden()
  await expect.poll(() => sha(onDrive), { timeout: 15_000 }).not.toBe(before)
  const saved = await readBack(onDrive)
  expect(saved.b1).toBe(200)
  expect(saved.b2, 'a cell nobody edited is still a number (#132)').toBe(0.2)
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

test('the viewer shows its sheet again after a visit to a spreadsheet document', async ({
  page
}) => {
  await importAndKeepOriginal(page)
  await page.getByRole('button', { name: 'Home' }).first().click()
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await switchToTab(page, 0)
  await waitForSheet(page)
  await expectCellSum(page, 'B3', '40')
})

// The sheet editor of a document brings styles that put the grid over the bar.
test('the bar stays above the grid once a spreadsheet document was opened', async ({ page }) => {
  const { name, onDrive, paused } = await importAndKeepOriginal(page)
  await page.getByRole('button', { name: 'Home' }).first().click()
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await switchToTab(page, 0)
  await waitForSheet(page)
  // The click fails if something covers the button.
  await paused.getByRole('button', { name: 'Save a copy' }).click()
  const copy = path.join(path.dirname(onDrive), name.replace(/\.xlsx$/, ' (copy).xlsx'))
  await expect.poll(() => existsSync(copy), { timeout: 15_000 }).toBe(true)
  await expect(paused).toBeHidden()
  await expectCellSum(page, 'B3', '40')
})

test.describe('formulas started from the toolbar', () => {
  // Wide enough for AutoSum to be on the toolbar, not in its "More" menu.
  test.use({ viewport: { width: 2400, height: 900 } })

  test('AutoSum leaves the caret inside the parentheses', async ({ page }) => {
    await importAndKeepOriginal(page)
    const autoSum = page.getByRole('button', { name: /^Auto SUM:\s*$/ })

    await selectCell(page, 'E8')
    await autoSum.click()
    await expect(cellInput(page)).toHaveText('=SUM()')
    await page.keyboard.type('7', { delay: 40 })
    await expect(cellInput(page)).toHaveText('=SUM(7)')
    await page.keyboard.press('Enter')
    await expectCellSum(page, 'E8', '7')

    // A click on a cell puts its reference in the formula (B1 holds 200).
    await selectCell(page, 'G9')
    await autoSum.click()
    await expect(cellInput(page)).toHaveText('=SUM()')
    const grid = await sheetCanvas(page).boundingBox()
    if (!grid) throw new Error('the grid has no box')
    await page.mouse.click(grid.x + 46 + 74 + 37, grid.y + 20 + 10)
    await expect(cellInput(page)).toHaveText('=SUM(B1)')
    await page.keyboard.press('Enter')
    await expectCellSum(page, 'G9', '200')

    // Under numbers, their range is filled in and the caret is after it.
    await enterCell(page, 'D2', '3')
    await enterCell(page, 'D3', '5')
    await selectCell(page, 'D4')
    await autoSum.click()
    await expect(cellInput(page)).toHaveText('=SUM(D2:D3)')
    await page.keyboard.type(',7', { delay: 40 })
    await expect(cellInput(page)).toHaveText('=SUM(D2:D3,7)')
    await page.keyboard.press('Enter')
    await expectCellSum(page, 'D4', '15')
  })

  test('the function dialog leaves the caret after the parenthesis', async ({ page }) => {
    await importAndKeepOriginal(page)
    await selectCell(page, 'E8')
    await page.getByRole('button', { name: /^Auto SUM: \S/ }).click()
    await page.getByText('Learn more...', { exact: true }).click()
    const dialog = page.locator('#luckysheet-search-formula')
    await dialog.locator('#searchFormulaListInput').fill('AVERAGE')
    await dialog.locator('.formulaList .listBox').first().click()
    await dialog.locator('.button-primary').click()
    await expect(cellInput(page)).toHaveText(/^=AVERAGE\w*\($/)
    await page.keyboard.type('7', { delay: 40 })
    await expect(cellInput(page)).toHaveText(/^=AVERAGE\w*\(7$/)
  })
})
