/**
 * First moments of a spreadsheet, before anyone clicks in the grid.
 *
 * Guards:
 *   - dynadoc#134: right after a sheet was shown, the name box read `A1:NaN`
 *     until the first click, because fortune-sheet gave the sheet a selection
 *     with no end row or column. It must read `A1`, for a new spreadsheet, for
 *     a saved one reopened after a reload, and for a sheet added from the +
 *     tab. (Imported sheets: spreadsheet-import.spec.ts.)
 *   - dynadoc#68: typing on a selected cell replaces its value; F2 and a
 *     double-click keep it and type after it, even when the keys arrive before
 *     fortune-sheet has moved the caret to the end.
 *   - opening a sheet is not an edit: the grid sends no `dynadoc-sheet-dirty`
 *     event, the one that marks the document as modified.
 *
 * Every text the name box shows is recorded in the page, so a value that only
 * flashes by is caught too, without waiting a fixed time.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import * as Y from 'yjs'
import type { Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import { createFromDashboard, createVariableFromMenu, openApp, uniqueToken } from './support/app'
import { STUB_ROOT } from './support/env'
import {
  cellInput,
  enterCell,
  expectCellSum,
  nameBox,
  selectCell,
  waitForSheet
} from './support/sheet'

type Recorder = { __sheetDirty: number; __nameBoxTexts: string[] }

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

/** Every text the name box showed since the page was loaded. */
const nameBoxTexts = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as Recorder).__nameBoxTexts)

/** `dynadoc-sheet-dirty` events since the page was loaded. */
const dirtyEvents = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as Recorder).__sheetDirty)

/** Clears the record, so the next check is about what happens from here. */
const resetRecord = (page: Page): Promise<void> =>
  page.evaluate(() => {
    ;(window as unknown as Recorder).__nameBoxTexts = []
  })

async function expectNameBoxNeverNaN(page: Page, when: string): Promise<void> {
  const texts = await nameBoxTexts(page)
  expect(texts.length, `the name box was seen ${when}`).toBeGreaterThan(0)
  expect(
    texts.filter((text) => text.includes('NaN')),
    `the name box ${when}`
  ).toEqual([])
}

test.beforeEach(async ({ page }) => {
  // Runs again on a reload, so each page load starts its own record.
  await page.addInitScript(() => {
    const w = window as unknown as Recorder
    w.__sheetDirty = 0
    w.__nameBoxTexts = []
    window.addEventListener('dynadoc-sheet-dirty', () => {
      w.__sheetDirty++
    })
    const record = (): void => {
      document.querySelectorAll('.fortune-name-box').forEach((box) => {
        const text = box.textContent ?? ''
        if (w.__nameBoxTexts[w.__nameBoxTexts.length - 1] !== text) w.__nameBoxTexts.push(text)
      })
    }
    new MutationObserver(record).observe(document, {
      childList: true,
      subtree: true,
      characterData: true
    })
  })
})

test('the name box reads A1 when a spreadsheet opens, and when it is reopened', async ({
  page
}) => {
  const value = uniqueToken()

  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await expect(nameBox(page)).toHaveText('A1')
  // The broken selection came with the grid's first renders: by now it would
  // have shown. Nothing was clicked yet.
  await expectNameBoxNeverNaN(page, 'of a new sheet, before any click')
  expect(await dirtyEvents(page), 'opening a new sheet is not an edit').toBe(0)

  // A value of this run only, so the sheet is reopened from its saved data
  // and not from a file an earlier run left on the stub's drive.
  await enterCell(page, 'C3', value)
  await expect
    .poll(() => sheetSaved(value), { message: 'the value is saved', timeout: 30_000 })
    .toBe(true)

  await page.reload()
  await waitForSheet(page)
  await expect(nameBox(page)).toHaveText('A1')
  await expectNameBoxNeverNaN(page, 'of a reopened sheet, before any click')
  expect(await dirtyEvents(page), 'reopening a sheet is not an edit').toBe(0)
  await selectCell(page, 'C3')
  await expect(page.locator('.fortune-fx-input').first()).toHaveText(value)
})

test('a sheet added from the + tab starts on A1', async ({ page, guard }) => {
  guard.allowPageError(
    /^TypeError: Cannot perform 'get' on a proxy that has been revoked/,
    'KNOWN BUG, not #134: fortune-sheet 1.0.4 changeSheet() reads ctx.hooks in a setTimeout, ' +
      'after the immer draft it was given is revoked, whenever an afterActivateSheet hook is ' +
      'set (useSheetVariables sets one). Adding a sheet goes through changeSheet, so the + tab ' +
      'throws this on main too.'
  )

  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await expect(nameBox(page)).toHaveText('A1')
  // Somewhere else on the first sheet, so the new sheet cannot inherit its selection.
  await selectCell(page, 'D4')

  const tabs = page.locator('.luckysheet-sheets-item-name')
  const before = await tabs.count()
  await resetRecord(page)
  await page.getByRole('button', { name: 'New sheet' }).first().click()
  await expect(tabs).toHaveCount(before + 1)

  await expect(nameBox(page)).toHaveText('A1')
  await expectNameBoxNeverNaN(page, 'of the added sheet, before any click')
})

/**
 * Presses keys (F2 or digits) without waiting for the page between them, after
 * an optional double-click: the way input queues up when the page is busy.
 */
async function pressTogether(
  page: Page,
  keys: string[],
  doubleClickAt?: { x: number; y: number }
): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  const sent: Promise<unknown>[] = []
  if (doubleClickAt) {
    for (const clickCount of [1, 2]) {
      for (const type of ['mousePressed', 'mouseReleased'] as const) {
        sent.push(
          cdp.send('Input.dispatchMouseEvent', {
            type,
            ...doubleClickAt,
            button: 'left',
            clickCount
          })
        )
      }
    }
  }
  for (const key of keys) {
    const text = key === 'F2' ? undefined : key
    const base = {
      key,
      code: text ? `Digit${key}` : key,
      windowsVirtualKeyCode: text ? key.charCodeAt(0) : 113
    }
    sent.push(
      cdp.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', text, ...base }),
      cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
    )
  }
  await Promise.all(sent)
  await cdp.detach()
}

test('typing on a cell replaces its value', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await enterCell(page, 'B2', '3')
  await enterCell(page, 'B3', '5')
  await enterCell(page, 'C2', '=SUM(B2:B3)')

  await selectCell(page, 'D5')
  await selectCell(page, 'B2')
  await pressTogether(page, ['1', '0'])
  await expect(cellInput(page)).toHaveText('10')
  await page.keyboard.press('Enter')
  await expectCellSum(page, 'B2', '10')
  await expectCellSum(page, 'C2', '15')
})

test('keys typed right after F2 go after the value', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await enterCell(page, 'B2', '3')
  await selectCell(page, 'B2')
  await pressTogether(page, ['F2', '1', '0'])
  await expect(cellInput(page)).toHaveText('310')
  await page.keyboard.press('Enter')
  await expectCellSum(page, 'B2', '310')

  // A cell with a variable shows the variable's name while it is edited.
  await selectCell(page, 'D1')
  await page.keyboard.type('@taux', { delay: 40 })
  await createVariableFromMenu(page, '0.2')
  await page.keyboard.press('Enter')
  await expectCellSum(page, 'D1', '0.2')
  await pressTogether(page, ['F2', '1', '0'])
  await expect(cellInput(page)).toHaveText('@taux10')
})

test('keys typed right after a double-click go after the value', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await enterCell(page, 'B2', '3')
  await selectCell(page, 'B2')
  // The hidden input box sits on the selected cell.
  const cell = await page.locator('.luckysheet-input-box').first().boundingBox()
  if (!cell) throw new Error('the selected cell has no box')
  await selectCell(page, 'D5')
  await pressTogether(page, ['0'], { x: cell.x + cell.width / 2, y: cell.y + cell.height / 2 })
  await expect(cellInput(page)).toHaveText('30')
  await page.keyboard.press('Enter')
  await expectCellSum(page, 'B2', '30')
})

test('editing in the formula bar keeps the focus there', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await enterCell(page, 'B2', '3')
  await selectCell(page, 'B2')
  const formulaBar = page.locator('.fortune-fx-input').first()
  await formulaBar.click()
  await expect(cellInput(page)).toHaveText('3')
  await expect(formulaBar).toBeFocused()
  await page.keyboard.press('End')
  await page.keyboard.type('0', { delay: 40 })
  await page.keyboard.press('Enter')
  await expectCellSum(page, 'B2', '30')
})
