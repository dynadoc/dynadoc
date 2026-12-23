#!/usr/bin/env node
/**
 * Gate: the sheets the app gives fortune-sheet start with a complete selection.
 *
 * fortune-sheet 1.0.4 gives a sheet with no selection `{ row: [0], column: [0] }`
 * when it is shown, so the name box read `A1:NaN` until the first click
 * (dynadoc#134). initialSelection.ts gives each sheet A1 before the Workbook
 * sees it; this checks that it does, that a valid selection is kept, that a
 * broken one is replaced, and that every way the app hands sheets to a
 * Workbook uses it: the editor's initial data, its updateSheet bridge method
 * (imports) and read-only sync, its beforeAddSheet hook (the + tab), and the
 * file viewer.
 *
 * Usage
 *   npm run test:smoke:sheet-initial-selection
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..')
const sheetDir = 'src/renderer/src/extensions/tiptap/CustomSpreadsheetExtension'

let failures = 0
const check = (what, got, expected) => {
  if (JSON.stringify(got) === JSON.stringify(expected)) {
    console.log(`[sheet-initial-selection]   ok    ${what}`)
  } else {
    failures++
    console.error(
      `[sheet-initial-selection]   FAIL  ${what}\n                              expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`
    )
  }
}

const A1 = [{ row: [0, 0], column: [0, 0], row_focus: 0, column_focus: 0 }]

const outDir = mkdtempSync(path.join(tmpdir(), 'sheet-initial-selection-'))
try {
  const compiled = path.join(outDir, 'initialSelection.mjs')
  const build = spawnSync(
    process.execPath,
    [
      path.join(repoRoot, 'node_modules', 'esbuild', 'bin', 'esbuild'),
      path.join(repoRoot, sheetDir, 'utils/initialSelection.ts'),
      '--bundle',
      '--format=esm',
      '--platform=neutral',
      `--outfile=${compiled}`
    ],
    { encoding: 'utf-8' }
  )
  if (build.status !== 0) {
    console.error(
      `[sheet-initial-selection] FAIL: could not compile\n${build.stdout}${build.stderr}`
    )
    process.exit(1)
  }
  const { withInitialSelection, seedInitialSelection } = await import(pathToFileURL(compiled).href)

  const fresh = { id: 'sheet-1', name: 'Sheet1', celldata: [] }
  const [seeded] = withInitialSelection([fresh])
  check('a new sheet starts on A1', seeded.luckysheet_select_save, A1)
  check('the rest of the sheet is kept', { ...seeded, luckysheet_select_save: undefined }, fresh)
  check('the sheet passed in is not changed', 'luckysheet_select_save' in fresh, false)

  const valid = [{ row: [2, 4], column: [1, 3], row_focus: 2, column_focus: 1 }]
  const [kept] = withInitialSelection([{ ...fresh, luckysheet_select_save: valid }])
  check('a valid selection is kept', kept.luckysheet_select_save, valid)

  const broken = [
    [{ row: [0], column: [0] }],
    [{ row: [0, null], column: [0, null], row_focus: 0, column_focus: 0 }],
    [{ row: [0, 0], column: [0, 0] }],
    [{ row: [0, NaN], column: [0, 0], row_focus: 0, column_focus: 0 }],
    []
  ]
  for (const selection of broken) {
    const [fixed] = withInitialSelection([{ ...fresh, luckysheet_select_save: selection }])
    check(`${JSON.stringify(selection)} is replaced by A1`, fixed.luckysheet_select_save, A1)
  }

  const several = withInitialSelection([fresh, { ...fresh, id: 'sheet-2' }])
  check(
    'every sheet of a workbook gets one',
    several.map((sheet) => sheet.luckysheet_select_save),
    [A1, A1]
  )

  // The + tab: fortune-sheet's beforeAddSheet hook gets the new sheet itself.
  const added = { name: 'Sheet2', id: 'sheet-2', config: {} }
  check(
    'seedInitialSelection returns nothing (false would cancel the add)',
    seedInitialSelection(added),
    undefined
  )
  check('a sheet added from the + tab gets A1, in place', added.luckysheet_select_save, A1)
  const addedWithOwn = { id: 'sheet-3', luckysheet_select_save: valid }
  seedInitialSelection(addedWithOwn)
  check(
    'an added sheet that has a valid selection keeps it',
    addedWithOwn.luckysheet_select_save,
    valid
  )
  const addedBroken = { id: 'sheet-4', luckysheet_select_save: [{ row: [0], column: [0] }] }
  seedInitialSelection(addedBroken)
  check('an added sheet with a broken selection gets A1', addedBroken.luckysheet_select_save, A1)
  check('no sheet is not an error', seedInitialSelection(undefined), undefined)

  // Every way the app hands sheets to a Workbook goes through the helper.
  const editor = readFileSync(
    path.join(repoRoot, sheetDir, 'components/react/ReactSpreadsheetEditor.tsx'),
    'utf8'
  )
  const setCalls = (editor.match(/setInitialData\(/g) || []).length
  const seededCalls = (editor.match(/setInitialData\(\s*withInitialSelection\(/g) || []).length
  check(
    'the spreadsheet editor seeds every initial data it sets',
    setCalls > 0 && setCalls === seededCalls,
    true
  )
  check(
    'the updateSheet bridge method (imports) seeds the sheets',
    /updateSheet:\s*\(data: any\[\]\)\s*=>\s*workbookRef\.current\?\.updateSheet\?\.\(\s*withInitialSelection\(data\)/.test(
      editor
    ),
    true
  )
  check(
    'the read-only sync seeds the sheets',
    /workbookRef\.current\.updateSheet\(\s*withInitialSelection\(payload\)\)/.test(editor),
    true
  )
  check(
    'the Workbook gets the beforeAddSheet hook (the + tab)',
    /beforeAddSheet:\s*seedInitialSelection/.test(editor) && /hooks=\{sheetHooks\}/.test(editor),
    true
  )
  const viewer = readFileSync(
    path.join(repoRoot, sheetDir, 'components/react/ReactSpreadsheetFileViewer.tsx'),
    'utf8'
  )
  check(
    'the file viewer seeds the sheets it loads',
    /setSheets\(\s*withInitialSelection\(/.test(viewer),
    true
  )
} finally {
  rmSync(outDir, { recursive: true, force: true })
}

if (failures) {
  console.error(`[sheet-initial-selection] ${failures} check(s) failed`)
  process.exit(1)
}
console.log('[sheet-initial-selection] all checks passed')
