#!/usr/bin/env node
/**
 * Gate: every sheet handed to fortune-sheet starts with a complete selection.
 *
 * fortune-sheet 1.0.4 gives a sheet with no selection `{ row: [0], column: [0] }`
 * when its grid mounts, so the name box read `A1:NaN` until the first click
 * (dynadoc#134). initialSelection.ts gives each sheet A1 before the Workbook
 * sees it; this checks that it does, that a valid selection is kept, that a
 * broken one is replaced, and that the spreadsheet editor and the file viewer
 * both use it.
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
  const { withInitialSelection } = await import(pathToFileURL(compiled).href)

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

  // Both places that mount a Workbook hand it sheets through the helper.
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
