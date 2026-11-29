#!/usr/bin/env node
/**
 * Gate: "Replace all worksheets" replaces the workbook, it does not append.
 *
 * fortune-sheet's updateSheet replaces only sheets whose id it knows and
 * appends the rest. Imported .xlsx sheets never carry the grid's ids, so the
 * import added them as extra tabs and left the empty first sheet in front: an
 * empty grid after opening an .xlsx, with no error (dynadoc#131).
 * spreadsheetImportPlan.ts decides the ids, the order, which sheet is shown and
 * which old sheets go; this checks each of those, and that the importer uses it.
 *
 * Usage
 *   npm run test:smoke:spreadsheet-import-plan
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..')

let failures = 0
const check = (what, got, expected) => {
  if (JSON.stringify(got) === JSON.stringify(expected)) {
    console.log(`[spreadsheet-import-plan]   ok    ${what}`)
  } else {
    failures++
    console.error(
      `[spreadsheet-import-plan]   FAIL  ${what}\n                              expected ${JSON.stringify(expected)}, got ${JSON.stringify(got)}`
    )
  }
}

const outDir = mkdtempSync(path.join(tmpdir(), 'spreadsheet-import-plan-'))
try {
  const compiled = path.join(outDir, 'spreadsheetImportPlan.mjs')
  const esbuild = path.join(repoRoot, 'node_modules', '.bin', 'esbuild')
  const build = spawnSync(
    esbuild,
    [
      path.join(repoRoot, 'src/renderer/src/services/export/spreadsheetImportPlan.ts'),
      '--bundle',
      '--platform=node',
      '--format=esm',
      `--outfile=${compiled}`
    ],
    { encoding: 'utf-8' }
  )
  if (build.status !== 0) {
    console.error(
      `[spreadsheet-import-plan] FAIL: could not compile\n${build.stdout}${build.stderr}`
    )
    process.exit(1)
  }
  const { planReplaceAll, applyReplaceAll, celldataToData } = await import(`file://${compiled}`)

  // A new grid holds one empty sheet; fortune-excel names the .xlsx sheets by
  // their sheetId.
  const existing = [{ id: 'sheet-1', name: 'Sheet1' }]
  const imported = [
    {
      id: '1',
      name: 'Budget',
      status: '1',
      config: { columnlen: { 0: 120 } },
      celldata: [
        { r: 0, c: 0, v: { v: 'Item', m: 'Item' } },
        { r: 1, c: 1, v: { v: 42, m: '42' } }
      ]
    },
    { id: '2', name: 'Notes', celldata: [{ r: 0, c: 0, v: { v: 7, m: '7' } }] }
  ]

  const plan = planReplaceAll(existing, 'sheet-1', imported)
  check(
    'the first imported sheet takes the id of the sheet on screen, so it replaces it',
    plan.sheets[0].id,
    'sheet-1'
  )
  check('and is the one shown', plan.sheets[0].status, 1)
  check('the others are not shown', plan.sheets[1].status, 0)
  check(
    'the imported names are kept',
    plan.sheets.map((s) => s.name),
    ['Budget', 'Notes']
  )
  check(
    'the tab order follows the file',
    plan.sheets.map((s) => s.order),
    [0, 1]
  )
  check('settings such as column widths are kept', plan.sheets[0].config, {
    columnlen: { 0: 120 }
  })
  check('a second sheet keeps its own id when it is free', plan.sheets[1].id, '2')
  check('nothing to delete when the only old sheet was replaced', plan.deleteIds, [])
  check(
    'the imported ids map to the ids the sheets got, for the widths set afterwards',
    plan.idMap,
    { 1: 'sheet-1', 2: '2' }
  )
  check(
    'cells are passed as a matrix, so the whole sheet is swapped (name included)',
    plan.sheets[0].data,
    [
      [{ v: 'Item', m: 'Item' }, null],
      [null, { v: 42, m: '42' }]
    ]
  )
  check('no celldata is passed along with the matrix', 'celldata' in plan.sheets[0], false)

  // A workbook that already has several sheets, one of them on screen.
  const several = planReplaceAll([{ id: 'a' }, { id: 'b' }, { id: '2' }], 'b', [
    { id: '1', name: 'One', celldata: [] },
    { id: '2', name: 'Two', celldata: [] }
  ])
  check('the sheet on screen is the one replaced', several.sheets[0].id, 'b')
  check(
    'an imported id already used by an old sheet is changed, so the delete cannot hit it',
    several.sheets[1].id !== '2' && !['a', 'b'].includes(several.sheets[1].id),
    true
  )
  check('every old sheet not replaced is deleted', several.deleteIds, ['a', '2'])

  check(
    'an import that produced no sheet changes nothing',
    planReplaceAll(existing, 'sheet-1', []),
    { sheets: [], deleteIds: [], idMap: {} }
  )
  check('an empty sheet is a 1 x 1 matrix', celldataToData([]), [[null]])

  // Against the grid itself: @fortune-sheet/core's own updateSheet and
  // deleteSheet, on a bare context.
  const core = await import(
    `file://${path.join(repoRoot, 'node_modules/@fortune-sheet/core/dist/index.esm.js')}`
  )
  const gridWith = (sheets, current) => {
    const ctx = {
      ...core.defaultContext(),
      luckysheetfile: sheets.map((sheet, order) => ({ ...sheet, order, data: [[null]] })),
      currentSheetId: current,
      defaultrowNum: 5,
      defaultcolumnNum: 5,
      hooks: {},
      allowEdit: true
    }
    const methods = {
      updateSheet: (data) => core.api.updateSheet(ctx, data),
      deleteSheet: (options) => core.api.deleteSheet(ctx, options)
    }
    const tabs = () =>
      [...ctx.luckysheetfile].sort((a, b) => Number(a.order) - Number(b.order)).map((s) => s.name)
    return { ctx, methods, tabs }
  }

  {
    const grid = gridWith(
      [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
        { id: 'c', name: 'C' }
      ],
      'a'
    )
    const names = ['Budget', 'Notes', 'Third']
    const planned = planReplaceAll(
      grid.ctx.luckysheetfile,
      'a',
      names.map((name, i) => ({ id: String(i + 1), name, celldata: [] }))
    )
    applyReplaceAll(grid.methods, planned)
    check('over three old sheets, the tabs are the imported ones, in order', grid.tabs(), names)
    check('the first imported sheet is the one on screen', grid.ctx.currentSheetId, 'a')
    check(
      'no two sheets share an order',
      new Set(grid.ctx.luckysheetfile.map((s) => Number(s.order))).size,
      3
    )
  }

  {
    // B3 = B2*2 on the first sheet, whose id changes from "1" to the grid's.
    const grid = gridWith([{ id: 'sheet-1', name: 'S' }], 'sheet-1')
    const planned = planReplaceAll(grid.ctx.luckysheetfile, 'sheet-1', [
      {
        id: '1',
        name: 'Budget',
        celldata: [
          { r: 1, c: 1, v: { v: 42 } },
          { r: 2, c: 1, v: { v: 84, f: '=B2*2' } }
        ],
        calcChain: [{ r: 2, c: 1, id: '1' }]
      }
    ])
    check('calcChain entries follow the new sheet id', planned.sheets[0].calcChain, [
      { r: 2, c: 1, id: 'sheet-1' }
    ])
    applyReplaceAll(grid.methods, planned)
    // A reopen: the grid rebuilds its formula map from calcChain.
    grid.ctx.formulaCache.formulaCellInfoMap = {}
    const data = core.getFlowdata(grid.ctx)
    data[1][1] = { v: 100, m: '100' }
    core.execFunctionGroup(grid.ctx, 1, 1, 100, 'sheet-1', data)
    const refreshed = (grid.ctx.groupValuesRefreshData || []).map((x) => `${x.r},${x.c}=${x.v}`)
    check('after a reopen, the formula on the renamed sheet recomputes', refreshed, ['2,1=200'])
  }

  // The importer uses the plan for "Replace all worksheets".
  const service = readFileSync(
    path.join(repoRoot, 'src/renderer/src/services/export/spreadsheetExchange.service.ts'),
    'utf8'
  )
  check(
    'importSpreadsheetFileToActiveSheet plans "replaceAll" with planReplaceAll',
    /options\.mode === 'replaceAll'[\s\S]{0,500}planReplaceAll\([\s\S]{0,200}applyReplaceAll\(/.test(
      service
    ),
    true
  )
  check(
    'the file dialog answer is used as a path, not indexed',
    /return files\[0\]/.test(service),
    false
  )
} finally {
  rmSync(outDir, { recursive: true, force: true })
}

if (failures > 0) {
  console.error(`[spreadsheet-import-plan] ${failures} check(s) failed`)
  process.exit(1)
}
console.log('[spreadsheet-import-plan] all checks passed')
