/**
 * Tables that calculate: formulas in the cells, links between tables and files,
 * and the window that shows them as a spreadsheet.
 *
 * Guards what used to go wrong:
 *   - with several tables, the value of a cell went to the cell of another one;
 *   - a result did not follow the cells it is made of;
 *   - an undo gave the change back but not the results;
 *   - each key in a table recalculated all of them;
 *   - a file added to the document took the place of the open one.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import {
  documentTabs,
  expectOpenDocumentPersisted,
  expectSavedToDisk,
  newTextDocument
} from './support/app'
import { reloadWithoutLocalCopy, stubCallsSettled } from './support/reload'

type WithEditor = HTMLElement & {
  editor: { commands: Record<string, (value: unknown) => boolean> }
}

/** The editor that shows: a document with several files has one for each. */
const text = (page: Page): Locator =>
  page.locator('.tiptap.ProseMirror[contenteditable="true"]').locator('visible=true').first()

const rows = (page: Page): Promise<string[]> =>
  text(page).evaluate((editor) =>
    [...editor.querySelectorAll('.doc-table > table > tr')].map((row) =>
      [...row.querySelectorAll(':scope > :is(td, th)')]
        .map((cell) => cell.textContent || '_')
        .join(' ')
    )
  )
const expectRows = (page: Page, wanted: string[]): Promise<void> =>
  expect.poll(() => rows(page)).toEqual(wanted)

const cellAt = (page: Page, index: number): Locator => text(page).locator('td').nth(index)

/** The editor reads a click a moment after it. */
async function goTo(page: Page, index: number): Promise<void> {
  await cellAt(page, index).click()
  await page.waitForTimeout(200)
}

const html = (table: string[][]): string =>
  `<table>${table
    .map((row) => `<tr>${row.map((cell) => `<td><p>${cell}</p></td>`).join('')}</tr>`)
    .join('')}</table><p></p>`

async function setTables(page: Page, ...tables: string[][][]): Promise<void> {
  await text(page).evaluate(
    (element, content) => (element as WithEditor).editor.commands.setContent(content),
    tables.map(html).join('')
  )
}

async function calculateIn(page: Page, index: number): Promise<void> {
  await goTo(page, index)
  // Each open file has a ribbon of its own.
  await page.getByText('Table tools', { exact: true }).locator('visible=true').first().click()
  await page
    .locator('.ribbon-body-wrapper')
    .getByText('Calculate in Table')
    .locator('visible=true')
    .first()
    .click()
}

const bar = (page: Page): Locator => page.locator('.formula-bar').locator('visible=true')
const field = (page: Page): Locator => bar(page).locator('.field input')

const COSTS = [
  ['Rent', '120'],
  ['Food', '7'],
  ['Sum', '']
]

test('results follow their cells, through an undo and a reload', async ({ page, guard }) => {
  await newTextDocument(page)
  await setTables(page, COSTS, [
    ['Half', ''],
    ['Twice', '']
  ])
  await calculateIn(page, 1)
  await calculateIn(page, 7)

  // In the cell, then in the bar, about a cell of the other table.
  await goTo(page, 5)
  await page.keyboard.type('=SUM(ABOVE)')
  await page.keyboard.press('Enter')
  await expectRows(page, ['Rent 120', 'Food 7', 'Sum 127', 'Half _', 'Twice _'])
  await goTo(page, 7)
  await field(page).fill('=Table1!B3/2')
  await field(page).press('Enter')
  await expectRows(page, ['Rent 120', 'Food 7', 'Sum 127', 'Half 63.5', 'Twice _'])
  await goTo(page, 9)
  await field(page).fill('=B1*4')
  await field(page).press('Enter')
  const before = ['Rent 120', 'Food 7', 'Sum 127', 'Half 63.5', 'Twice 254']
  await expectRows(page, before)

  await goTo(page, 3)
  await page.keyboard.press('End')
  await page.keyboard.type('3')
  const after = ['Rent 120', 'Food 73', 'Sum 193', 'Half 96.5', 'Twice 386']
  await expectRows(page, after)
  await page.keyboard.press('ControlOrMeta+z')
  await expectRows(page, before)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expectRows(page, after)

  await expectSavedToDisk('386')
  await expectOpenDocumentPersisted()
  await stubCallsSettled(guard)
  await reloadWithoutLocalCopy(page)
  await expect(cellAt(page, 9)).toHaveText('386', { timeout: 60_000 })
  await expectRows(page, after)
  await goTo(page, 5)
  await expect(field(page)).toHaveValue('=SUM(ABOVE)')
  // Still live, and the formula goes along with its row.
  await goTo(page, 1)
  await page.keyboard.press('End')
  await page.keyboard.type('0')
  await expectRows(page, ['Rent 1200', 'Food 73', 'Sum 1273', 'Half 636.5', 'Twice 2546'])
})

test('two files of a document calculate together', async ({ page, guard }) => {
  await newTextDocument(page)
  await setTables(page, COSTS)
  await calculateIn(page, 1)
  await goTo(page, 5)
  await page.keyboard.type('=SUM(ABOVE)')
  await page.keyboard.press('Enter')
  await expect(cellAt(page, 5)).toHaveText('127')
  await goTo(page, 5)
  await bar(page).locator('.cell-name').fill('budget')
  await page.keyboard.press('Enter')
  await expectSavedToDisk('127')

  await page.getByRole('button', { name: 'Show left sidebar' }).click()
  await page.getByTitle('Explorer', { exact: true }).first().click()
  await page.getByRole('button', { name: 'New file…' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'New file' })
  await dialog.locator('[data-kind="text"]').click()
  await dialog.getByLabel('Name').fill('costs')
  await dialog.getByRole('button', { name: 'Create' }).click()
  // The new file is beside the first one, not in its place.
  await expect(documentTabs(page)).toHaveCount(2)
  await expect(documentTabs(page).nth(0)).toContainText('New Document')
  await expect(documentTabs(page).nth(1)).toContainText('costs')
  await expect(text(page).locator('td')).toHaveCount(0)

  await setTables(page, [
    ['Half', '={budget}/2'],
    ['Rent', '=[index.html]Table1!B1']
  ])
  await calculateIn(page, 0)
  await expectRows(page, ['Half 63.5', 'Rent 120'])

  await documentTabs(page).nth(0).click()
  await expect(cellAt(page, 1)).toHaveText('120')
  await goTo(page, 1)
  await page.keyboard.press('End')
  await page.keyboard.type('0')
  await expect(cellAt(page, 5)).toHaveText('1207')
  await documentTabs(page).nth(1).click()
  await expectRows(page, ['Half 603.5', 'Rent 1200'])

  // Each tab still has its own file after a save and a reload.
  await expectSavedToDisk('603.5')
  await expectOpenDocumentPersisted()
  await stubCallsSettled(guard)
  await reloadWithoutLocalCopy(page)
  await expect(documentTabs(page)).toHaveCount(2, { timeout: 60_000 })
  await expect(documentTabs(page).nth(0)).toContainText('New Document')
  await expect(documentTabs(page).nth(1)).toContainText('costs')
  await expectRows(page, ['Half 603.5', 'Rent 1200'])
  await documentTabs(page).nth(0).click()
  await expectRows(page, ['Rent 1200', 'Food 7', 'Sum 1207'])
})

test('the tables show as the sheets of a spreadsheet', async ({ page }) => {
  await newTextDocument(page)
  await setTables(page, COSTS, [['Half', '']])
  await calculateIn(page, 1)
  await calculateIn(page, 7)
  await bar(page).getByRole('button', { name: 'Table Sheets' }).click()
  const dialog = page.getByRole('dialog', { name: 'Table Sheets' })
  await expect(dialog.getByText('Table1', { exact: true }).first()).toBeVisible()
  await expect(dialog.getByText('Table2', { exact: true }).first()).toBeVisible()
  await dialog.getByRole('button', { name: 'OK' }).click()
  await expect(dialog).toHaveCount(0)
  await expectRows(page, ['Rent 120', 'Food 7', 'Sum _', 'Half _'])
})

test('typing among 100 tables that calculate does not wait', async ({ page }) => {
  await newTextDocument(page)
  await text(page).evaluate((element) => {
    const cell = (value: string, formula = ''): string =>
      `<td${formula ? ` data-excel-table-raw="${formula}"` : ''}><p>${value}</p></td>`
    const table = (n: number): string =>
      `<table data-excel-table-sheet="Table${n}">
        <tr>${cell(`row ${n}`)}${cell('1')}</tr>
        <tr>${cell('Sum')}${cell('0', n > 1 ? `=B1+Table${n - 1}!B2` : '=B1')}</tr>
      </table>`
    ;(element as WithEditor).editor.commands.setContent(
      Array.from({ length: 100 }, (_, i) => table(i + 1)).join('<p>x</p>')
    )
  })
  // Each one adds to the one before it.
  await expect(text(page).locator('td').last()).toHaveText('100', { timeout: 60_000 })

  await goTo(page, 1)
  await page.keyboard.press('End')
  await page.waitForTimeout(1500)
  const client = await page.context().newCDPSession(page)
  await client.send('Performance.enable')
  const script = async (): Promise<number> =>
    (await client.send('Performance.getMetrics')).metrics.find(
      ({ name }) => name === 'ScriptDuration'
    )!.value
  const start = await script()
  await page.keyboard.type('0000', { delay: 60 })
  await expect(text(page).locator('td').last()).toHaveText('10099')
  expect(((await script()) - start) / 4).toBeLessThan(0.6)
})
