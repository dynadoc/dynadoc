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
 *     both with the formula and the defined name back in Excel form.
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
import { newTextDocument, openApp, uniqueToken } from './support/app'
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
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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

test('an .xlsx computes its defined names, reports what it lost and asks before overwriting', async ({
  page
}) => {
  const { paused } = await importAndKeepOriginal(page)
  await expect(paused.getByRole('button', { name: 'Save a copy' })).toBeVisible()
  await expect(paused.getByRole('button', { name: 'Save over the original' })).toBeVisible()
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
  // The bridge's part of the upload: the app reads the picked file from memory.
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
