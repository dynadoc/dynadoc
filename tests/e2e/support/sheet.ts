/**
 * Driving a fortune-sheet grid. The grid is one canvas: cells have no DOM, so
 * they are reached by position, and every click is checked against the name
 * box, which says which cell is selected. Values are read back through the
 * status area (Sum/Count of the selection), the one place the grid writes a
 * computed value into the DOM. With several spreadsheets open, only the one in
 * the active tab is visible, and that is the one these helpers drive.
 */
import { expect, type Locator, type Page } from '@playwright/test'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import * as Y from 'yjs'
import { STUB_ROOT } from './env'

// fortune-sheet's defaults: a 46 px row header, a 20 px column header, and
// cells of 73 x 19 px plus a 1 px grid line.
const ROW_HEADER = 46
const COLUMN_HEADER = 20
const CELL_WIDTH = 74
const CELL_HEIGHT = 20

export function sheetCanvas(page: Page): Locator {
  return page.locator('canvas.fortune-sheet-canvas').filter({ visible: true }).first()
}

export function nameBox(page: Page): Locator {
  return page.locator('.fortune-name-box').filter({ visible: true }).first()
}

export function statArea(page: Page): Locator {
  return page.locator('.fortune-stat-area').filter({ visible: true }).first()
}

export function cellInput(page: Page): Locator {
  return page.locator('.luckysheet-cell-input').first()
}

/** Waits for the grid to be drawn and ready for input. */
export async function waitForSheet(page: Page): Promise<void> {
  await expect(sheetCanvas(page)).toBeVisible({ timeout: 60_000 })
  await expect(nameBox(page)).toBeVisible()
  await expect
    .poll(async () => (await sheetCanvas(page).boundingBox())?.width ?? 0)
    .toBeGreaterThan(400)
}

/** The middle of a cell on the page, by its A1 address ("B2"). */
export async function cellCenter(page: Page, address: string): Promise<{ x: number; y: number }> {
  const match = /^([A-Z])(\d+)$/.exec(address)
  if (!match) throw new Error(`unsupported cell address ${address}`)
  const column = match[1].charCodeAt(0) - 'A'.charCodeAt(0)
  const row = Number(match[2]) - 1
  const box = await sheetCanvas(page).boundingBox()
  if (!box) throw new Error('the grid has no box')
  return {
    x: box.x + ROW_HEADER + CELL_WIDTH * column + CELL_WIDTH / 2,
    y: box.y + COLUMN_HEADER + CELL_HEIGHT * row + CELL_HEIGHT / 2
  }
}

/** Selects a cell by its A1 address ("B2"), and checks the selection. */
export async function selectCell(page: Page, address: string): Promise<void> {
  const { x, y } = await cellCenter(page, address)
  await page.mouse.click(x, y)
  await expect(nameBox(page)).toHaveText(address)
}

/** Selects a cell, types into it and commits with Enter. */
export async function enterCell(page: Page, address: string, text: string): Promise<void> {
  await selectCell(page, address)
  await page.keyboard.type(text, { delay: 40 })
  await page.keyboard.press('Enter')
}

/** Every sheet data file on the stub's drive, decoded: path and snapshot JSON. */
export function savedSheets(): Array<{ file: string; snapshot: string }> {
  const found: Array<{ file: string; snapshot: string }> = []
  const walk = (dir: string): void => {
    if (!existsSync(dir)) return
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name)
      if (statSync(full).isDirectory()) {
        walk(full)
      } else if (path.basename(path.dirname(full)) === 'sheet' && name.endsWith('.json')) {
        const doc = new Y.Doc()
        try {
          Y.applyUpdate(doc, new Uint8Array(readFileSync(full)))
          found.push({ file: full, snapshot: JSON.stringify(doc.getMap('snapshot').toJSON()) })
        } catch {
          found.push({ file: full, snapshot: '' })
        } finally {
          doc.destroy()
        }
      }
    }
  }
  walk(STUB_ROOT)
  return found
}

/** The numeric value of a cell, as the status area sums it. */
export async function expectCellSum(page: Page, address: string, sum: string): Promise<void> {
  await selectCell(page, address)
  await expect(statArea(page)).toContainText(`Sum: ${sum}`)
}
