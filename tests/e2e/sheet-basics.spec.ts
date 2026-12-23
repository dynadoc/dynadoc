/**
 * First moments of a spreadsheet, before anyone clicks in the grid.
 *
 * Guards:
 *   - dynadoc#134: right after a sheet was shown, the name box read `A1:NaN`
 *     until the first click, because fortune-sheet gave the sheet a selection
 *     with no end row or column. It must read `A1`, for a new spreadsheet, for
 *     a saved one reopened after a reload, and for a sheet added from the +
 *     tab. (Imported sheets: spreadsheet-import.spec.ts.)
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
import { createFromDashboard, openApp, uniqueToken } from './support/app'
import { STUB_ROOT } from './support/env'
import { enterCell, nameBox, selectCell, waitForSheet } from './support/sheet'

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
