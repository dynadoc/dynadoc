/**
 * Tables: what the mouse, the ribbon and the menus do to one.
 *
 * Guards what used to go wrong:
 *   - deleting a cell, a column or the table did nothing, or asked twice;
 *   - a line between two columns could hardly be caught with the mouse;
 *   - merged cells: a column added or deleted beside them broke the table;
 *   - a right click on selected cells lost the selection;
 *   - the dialogs acted as another one of the same kind;
 *   - typing in a long table took a second for each key.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import { expectSavedToDisk, newTextDocument, textEditor } from './support/app'

/** Each row as "a1 b1", "_" for a cell without text, with the columns and rows a cell goes over. */
const rows = (page: Page): Promise<string[]> =>
  textEditor(page).evaluate((editor) =>
    [...editor.querySelectorAll<HTMLTableRowElement>('.doc-table > table > tr')].map((row) =>
      [...row.querySelectorAll<HTMLTableCellElement>(':scope > :is(td, th)')]
        .map((cell) => {
          const over = [
            cell.colSpan > 1 && `c${cell.colSpan}`,
            cell.rowSpan > 1 && `r${cell.rowSpan}`
          ]
          return [cell.textContent || '_', ...over.filter(Boolean)].join(':')
        })
        .join(' ')
    )
  )
const expectRows = (page: Page, wanted: string[]): Promise<void> =>
  expect.poll(() => rows(page)).toEqual(wanted)

const cell = (page: Page, text: string): Locator =>
  textEditor(page)
    .locator('td, th')
    .filter({ hasText: new RegExp(`^${text}$`) })
const boxOf = async (
  place: Locator
): Promise<{ x: number; y: number; width: number; height: number }> => (await place.boundingBox())!

/** The editor reads a click a moment after it. */
async function goTo(page: Page, text: string): Promise<void> {
  await cell(page, text).click()
  await page.waitForTimeout(100)
}

async function drag(page: Page, x: number, y: number, byX: number, byY: number): Promise<void> {
  await page.mouse.move(x, y)
  await page.waitForTimeout(50)
  await page.mouse.down()
  await page.mouse.move(x + byX, y + byY, { steps: 6 })
  await page.mouse.up()
}

async function selectCells(page: Page, from: string, to: string): Promise<void> {
  const [start, end] = [await boxOf(cell(page, from)), await boxOf(cell(page, to))]
  const x = start.x + 40
  const y = start.y + start.height / 2
  await drag(page, x, y, end.x + 50 - x, end.y + end.height / 2 - y)
  await expect(textEditor(page).locator('.selectedCell').first()).toBeAttached()
}

const ribbon = (page: Page): Locator => page.locator('.ribbon-body-wrapper')
const tool = (page: Page, name: string): Locator =>
  ribbon(page).locator(`button[title^="${name}"]`).first()

/** Opens a tab of the ribbon. It stays the one shown while the cursor is in the table. */
async function openTab(page: Page, name: string): Promise<void> {
  await page.getByText(name, { exact: true }).first().click()
}
async function choose(page: Page, menu: string, item: string): Promise<void> {
  await tool(page, menu).click()
  await page.locator('.menu-panel').getByText(item, { exact: true }).last().click()
}
const confirm = (page: Page): Promise<void> =>
  page.getByRole('dialog').getByRole('button', { name: 'OK' }).click()

const START = ['a1 b1 c1', 'a2 b2 c2', 'a3 b3 c3']

/** A table of three by three from the grid of the Insert tab, filled with the keyboard. */
async function insertTable(page: Page): Promise<void> {
  await newTextDocument(page)
  await openTab(page, 'Insert')
  await tool(page, 'Table').click()
  await page.locator('[data-role="table-grid"] .squares button').nth(22).click()
  await expectRows(page, ['_ _ _', '_ _ _', '_ _ _'])
  const texts = START.join(' ').split(' ')
  for (const [i, text] of texts.entries()) {
    await page.keyboard.type(text)
    if (i < texts.length - 1) await page.keyboard.press('Tab')
  }
  await expectRows(page, START)
}

test('columns and rows are resized with the mouse, and kept', async ({ page }) => {
  await insertTable(page)
  const before = await boxOf(cell(page, 'b2'))
  await drag(page, before.x + before.width - 1, before.y + 10, 60, 0)
  await expect
    .poll(async () => Math.round((await boxOf(cell(page, 'b2'))).width - before.width))
    .toBe(60)
  await drag(page, before.x + 40, before.y + before.height - 1, 0, 30)
  await expect
    .poll(async () => Math.round((await boxOf(cell(page, 'b2'))).height - before.height))
    .toBe(30)

  const b2 = await boxOf(cell(page, 'b2'))
  await page.mouse.move(b2.x + 10, b2.y + 10)
  await page.locator('.table-add-column').click()
  await expectRows(
    page,
    START.map((row) => `${row} _`)
  )
  await page.locator('.table-add-row').click()
  await expectRows(page, [...START.map((row) => `${row} _`), '_ _ _ _'])
  await expectSavedToDisk('data-column-size')
})

test('cells, rows, columns and the table are deleted, and come back', async ({ page }) => {
  await insertTable(page)
  await openTab(page, 'Table tools')
  const undo = async (): Promise<void> => {
    await page.keyboard.press('ControlOrMeta+z')
    await expectRows(page, START)
  }
  await goTo(page, 'b2')
  await choose(page, 'Delete', 'Delete Columns')
  await expectRows(page, ['a1 c1', 'a2 c2', 'a3 c3'])
  await undo()
  await goTo(page, 'b2')
  await choose(page, 'Delete', 'Delete Rows')
  await expectRows(page, ['a1 b1 c1', 'a3 b3 c3'])
  await undo()
  await goTo(page, 'b2')
  await choose(page, 'Delete', 'Delete Cells...')
  await confirm(page)
  await expectRows(page, ['a1 b1 c1', 'a2 c2 _', 'a3 b3 c3'])
  await undo()
  await goTo(page, 'b2')
  await choose(page, 'Delete', 'Delete Table')
  await expectRows(page, [])
  await undo()

  // The whole table from its handle, and the Backspace key: no question, in one go.
  await goTo(page, 'b2')
  await page.locator('.table-move').click()
  await page.keyboard.press('Backspace')
  await expectRows(page, [])
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('several rows and columns are added at once, on each side', async ({ page }) => {
  await insertTable(page)
  await openTab(page, 'Table tools')
  await goTo(page, 'b2')
  await tool(page, 'Insert').click()
  await page.getByLabel('Number: Rows Above').fill('2')
  await page.getByRole('button', { name: 'Rows Above' }).click()
  await expectRows(page, ['a1 b1 c1', '_ _ _', '_ _ _', 'a2 b2 c2', 'a3 b3 c3'])
  await goTo(page, 'b2')
  await choose(page, 'Insert', 'Columns Left')
  await expectRows(page, ['a1 _ b1 c1', '_ _ _ _', '_ _ _ _', 'a2 _ b2 c2', 'a3 _ b3 c3'])
})

test('cells are merged from the right-click menu, and split again', async ({ page }) => {
  await insertTable(page)
  await openTab(page, 'Table tools')
  await selectCells(page, 'b1', 'c2')
  await cell(page, 'c1').click({ button: 'right' })
  await page.locator('.menu-panel').getByText('Merge Cells', { exact: true }).last().click()
  await expectRows(page, ['a1 b1c1b2c2:c2:r2', 'a2', 'a3 b3 c3'])

  // A column beside the merged cell goes through every row.
  await goTo(page, 'a2')
  await choose(page, 'Insert', 'Columns Right')
  await expectRows(page, ['a1 _ b1c1b2c2:c2:r2', 'a2 _', 'a3 _ b3 c3'])

  await goTo(page, 'a3')
  await tool(page, 'Split Cells').click()
  await confirm(page)
  await expectRows(page, ['a1:c2 _ b1c1b2c2:c2:r2', 'a2:c2 _', 'a3 _ _ b3 c3'])
})

test('a style, a formula and a sort', async ({ page }) => {
  await insertTable(page)
  await openTab(page, 'Table style')
  await ribbon(page).getByRole('button', { name: 'Blue', exact: true }).click()
  await expect(cell(page, 'a1')).toHaveCSS('background-color', 'rgb(68, 114, 196)')

  await openTab(page, 'Table tools')
  await goTo(page, 'a1')
  await tool(page, 'Sort').click()
  await page.getByRole('dialog').getByLabel('Descending').first().check()
  await page.getByRole('dialog').getByLabel('No header row').check()
  await confirm(page)
  await expectRows(page, ['a3 b3 c3', 'a2 b2 c2', 'a1 b1 c1'])

  for (const [from, to] of [
    ['b2', '40'],
    ['b1', '2']
  ]) {
    await goTo(page, from)
    await page.keyboard.press('End')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Backspace')
    await page.keyboard.type(to)
  }
  await goTo(page, 'c1')
  await tool(page, 'Formula').click()
  await page.getByRole('dialog').locator('input').first().fill('=SUM(B2:B3)')
  await confirm(page)
  await expectRows(page, ['a3 b3 c3', 'a2 40 c2', 'a1 2 42'])
})

test('typing in a table of 150 rows does not wait', async ({ page }) => {
  await insertTable(page)
  await textEditor(page).evaluate((element) => {
    const row = (i: number): string =>
      `<tr><td><p>row ${i}</p></td>${'<td><p>x</p></td>'.repeat(5)}</tr>`
    const { editor } = element as unknown as {
      editor: { commands: Record<string, (html: string) => void> }
    }
    editor.commands.setContent(
      `<table>${Array.from({ length: 150 }, (_, i) => row(i)).join('')}</table>`
    )
  })
  await goTo(page, 'row 2')
  await page.keyboard.press('End')
  await page.waitForTimeout(1500)
  // The time of the script alone: that of the page depends on the computer.
  const client = await page.context().newCDPSession(page)
  await client.send('Performance.enable')
  const script = async (): Promise<number> =>
    (await client.send('Performance.getMetrics')).metrics.find(
      ({ name }) => name === 'ScriptDuration'
    )!.value
  const start = await script()
  await page.keyboard.type('0123456789', { delay: 30 })
  await expect(cell(page, 'row 20123456789')).toBeVisible()
  // It was a second for each key.
  expect(((await script()) - start) / 10).toBeLessThan(0.4)
})
