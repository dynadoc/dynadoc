/**
 * First moments of a spreadsheet, before anyone clicks in the grid.
 *
 * Guards:
 *   - dynadoc#134: right after a spreadsheet opened, the name box read
 *     `A1:NaN` until the first click, because fortune-sheet gave the sheet a
 *     selection with no end row or column. It must read `A1`, for a new sheet
 *     and for a saved one reopened after a reload;
 *   - opening a sheet is not an edit: the grid sends no `dynadoc-sheet-dirty`
 *     event, the one that marks the document as modified.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import * as Y from 'yjs'
import type { Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import { createFromDashboard, openApp } from './support/app'
import { STUB_ROOT } from './support/env'
import { enterCell, nameBox, selectCell, waitForSheet } from './support/sheet'

/** Whether a sheet data file on the stub's drive holds this value. */
function sheetSaved(value: string): boolean {
  const walk = (dir: string): boolean => {
    if (!existsSync(dir)) return false
    return readdirSync(dir).some((name) => {
      const full = path.join(dir, name)
      if (statSync(full).isDirectory()) return walk(full)
      if (path.basename(dir) !== 'sheet' || !name.endsWith('.json')) return false
      const doc = new Y.Doc()
      try {
        Y.applyUpdate(doc, new Uint8Array(readFileSync(full)))
        return JSON.stringify(doc.getMap('snapshot').toJSON()).includes(value)
      } catch {
        return false
      } finally {
        doc.destroy()
      }
    })
  }
  return walk(STUB_ROOT)
}

/** The name box reads A1 for a while: the broken selection came after the grid settled. */
async function expectNameBoxStaysA1(page: Page): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await expect(nameBox(page)).toHaveText('A1')
    await page.waitForTimeout(500)
  }
}

/** `dynadoc-sheet-dirty` events since the page was loaded. */
const dirtyEvents = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __sheetDirty: number }).__sheetDirty)

test('the name box reads A1 when a spreadsheet opens, and when it is reopened', async ({
  page
}) => {
  // Runs again on the reload, so the count starts from zero there too.
  await page.addInitScript(() => {
    const w = window as unknown as { __sheetDirty: number }
    w.__sheetDirty = 0
    window.addEventListener('dynadoc-sheet-dirty', () => {
      w.__sheetDirty++
    })
  })

  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await expectNameBoxStaysA1(page)
  expect(await dirtyEvents(page), 'opening a new sheet is not an edit').toBe(0)

  // A value, so the sheet is reopened from its saved data.
  await enterCell(page, 'C3', '7373')
  await expect
    .poll(() => sheetSaved('7373'), { message: 'the value is saved', timeout: 30_000 })
    .toBe(true)

  await page.reload()
  await waitForSheet(page)
  await expectNameBoxStaysA1(page)
  expect(await dirtyEvents(page), 'reopening a sheet is not an edit').toBe(0)
  await selectCell(page, 'C3')
  await expect(page.locator('.fortune-fx-input').first()).toHaveText('7373')
})
