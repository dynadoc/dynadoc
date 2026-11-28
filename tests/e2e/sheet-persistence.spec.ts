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
 *   - after a reload, the value is in the grid again.
 * The KNOWN BUG allow-list entry for this write is gone, so the fixtures fail
 * any test in which the write is refused again.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import * as Y from 'yjs'
import { test, expect } from './support/fixtures'
import { createFromDashboard, expectOpenDocumentPersisted, openApp } from './support/app'
import { STUB_ROOT } from './support/env'
import { enterCell, selectCell, waitForSheet } from './support/sheet'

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

  expect(fileHolding('1313'), 'each spreadsheet has its own file').not.toBe(fileHolding('4242'))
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
