/**
 * A web spreadsheet keeps its data (dynadoc#155).
 *
 * The sheet's data is a binary Yjs update. On the web it was handed to the
 * bridge's JSON write as a Buffer, which the bridge stringifies (the stub
 * refuses it), so nothing was ever saved, and reading the file back as text
 * would have mangled it anyway. It now goes as base64, declared as such, and
 * comes back through the asset route as bytes.
 *
 * Guards:
 *   - a typed value reaches the sheet's data file on the drive, and two
 *     spreadsheets keep two files with their own values;
 *   - after a reload, the value is in the grid again;
 *   - when the sheet's file cannot be read, the empty grid shown instead is
 *     never written over it.
 * The KNOWN BUG allow-list entry for this write is gone, so the fixtures fail
 * any test in which the write is refused again.
 */
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import * as Y from 'yjs'
import { test, expect } from './support/fixtures'
import { createFromDashboard, expectOpenDocumentPersisted, openApp } from './support/app'
import { STUB_ROOT } from './support/env'
import { enterCell, selectCell, waitForSheet } from './support/sheet'

/** The stub reads failure rules from this file on every call (tools/stub-bridge). */
const FAILURE_FILE = `${STUB_ROOT}.failures`

/** Every sheet data file on the stub's drive, decoded: path and snapshot JSON. */
function savedSheets(): Array<{ file: string; snapshot: string }> {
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

function fileHolding(value: string): string | undefined {
  return savedSheets().find(
    (sheet) => sheet.snapshot.includes(`"${value}"`) || sheet.snapshot.includes(`:${value}`)
  )?.file
}

test('two spreadsheets keep their own data on the drive', async ({ page }) => {
  await openApp(page)

  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await enterCell(page, 'B2', '4242')
  await expect
    .poll(() => fileHolding('4242'), { message: 'the first value is saved', timeout: 30_000 })
    .toBeTruthy()

  await page.getByRole('button', { name: 'Home' }).first().click()
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await enterCell(page, 'B2', '1313')
  await expect
    .poll(() => fileHolding('1313'), { message: 'the second value is saved', timeout: 30_000 })
    .toBeTruthy()

  // Both values are still on the drive, in two different files: a second
  // sheet that overwrote the first one's file would leave 4242 nowhere.
  const first = fileHolding('4242')
  const second = fileHolding('1313')
  expect(first, 'the first value is still on the drive').toBeTruthy()
  expect(second, 'the second value is on the drive').toBeTruthy()
  expect(second, 'each spreadsheet has its own file').not.toBe(first)

  // And the first spreadsheet still shows its own value.
  await page.locator('.tablist-scroll button[draggable="true"]').first().click()
  // A grid that was in a hidden tab only redraws on a window resize
  // (fortune-sheet measures its box on resize); a person's window gets one
  // sooner or later, the test sends it.
  await page.evaluate(() => window.dispatchEvent(new Event('resize')))
  await waitForSheet(page)
  await selectCell(page, 'A1')
  await selectCell(page, 'B2')
  await expect(page.locator('.fortune-fx-input').filter({ visible: true }).first()).toHaveText(
    '4242'
  )
})

test('a sheet whose file cannot be read is not overwritten by its empty grid', async ({
  page,
  guard
}) => {
  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await enterCell(page, 'D4', '8686')
  await expect
    .poll(() => fileHolding('8686'), { message: 'the value is saved', timeout: 30_000 })
    .toBeTruthy()
  const stored = fileHolding('8686')!
  const storedBytes = readFileSync(stored)
  await expectOpenDocumentPersisted()

  // From now on the stub refuses to serve that file, as a bridge answering a
  // 5xx or an expired token would. A rule names a path suffix without spaces,
  // so the document folder ("New Document") is left out of it.
  const suffix = path.relative(STUB_ROOT, stored).split(path.sep).slice(-3).join('/')
  writeFileSync(FAILURE_FILE, `fs:serveAsset ${suffix} refuse the asset server is down\n`)
  guard.allowStubFailure(
    'fs:serveAsset',
    new RegExp(`${suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
    /the asset server is down/,
    'injected by this test: the read of the sheet file fails'
  )
  guard.allowConsoleError(
    /^readAssetBlob failed/,
    'the web driver logs the refused read this test injects'
  )
  try {
    let skippedWrites = 0
    page.on('console', (message) => {
      if (message.text().includes('its file is left untouched')) skippedWrites += 1
    })
    await page.reload()
    const alert = page.getByRole('dialog', { name: 'Spreadsheet not loaded' })
    await expect(alert).toBeVisible({ timeout: 60_000 })
    await alert.getByRole('button', { name: 'OK' }).click()

    // An edit on the empty grid is not written over the stored workbook.
    await waitForSheet(page)
    await enterCell(page, 'B2', '1')
    await expect
      .poll(() => skippedWrites, { message: 'the save was refused', timeout: 20_000 })
      .toBeGreaterThan(0)
    expect(readFileSync(stored).equals(storedBytes), 'the stored workbook is unchanged').toBe(true)
  } finally {
    rmSync(FAILURE_FILE, { force: true })
  }
})

test('a value typed in a web spreadsheet is there after a reload', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await enterCell(page, 'C3', '5151')
  await expect
    .poll(() => fileHolding('5151'), { message: 'the value is saved', timeout: 30_000 })
    .toBeTruthy()
  await expectOpenDocumentPersisted()

  await page.reload()
  await waitForSheet(page)
  await selectCell(page, 'B1')
  await selectCell(page, 'C3')
  await expect(page.locator('.fortune-fx-input').first()).toHaveText('5151')
})
