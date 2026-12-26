# Import report

After an Office file is imported, Dynadoc can say what came through as it
was, what was approximated and what was lost. This page describes the report
every converter produces, so the in-app .xlsx import, the Word converter
(`bin/DocxToHtml`, #142) and the API bridge can all write the same thing and
the app can read any of them.

Code: `src/renderer/src/services/conversion/importFidelity.ts` (types, the
collector, the reader), `xlsxImportFidelity.ts` and `xlsxImport.ts` (the .xlsx
producer), `importFidelityToast.ts` (the panel), `importReportStore.ts` (where
reports are kept). Test:
`tests/smoke/xlsx-import-fidelity.test.mjs`.

## Shape (version 1)

```json
{
  "version": 1,
  "source": { "name": "Budget.xlsx", "kind": "xlsx", "sha256": "9f2c..." },
  "unavailable": [],
  "items": [
    { "kind": "formulas", "status": "converted", "count": 12 },
    {
      "kind": "formulas",
      "status": "lost",
      "count": 1,
      "reason": "formulas that read another workbook are replaced by their last value",
      "places": [{ "sheet": "Summary", "cell": "A4" }]
    },
    {
      "kind": "charts",
      "status": "lost",
      "count": 2,
      "reason": "charts are not converted",
      "places": [{ "part": "xl/charts/chart1.xml" }, { "part": "xl/charts/chart2.xml" }]
    }
  ]
}
```

- `version`: 1. A reader refuses any other version (`parseImportFidelityReport`
  returns null) rather than guess.
- `source.kind`: `xlsx`, `xls`, `csv`, `docx` or `pptx`. `sha256` of the bytes
  imported, when the producer can compute it.
- `unavailable`: why the report may be incomplete, one sentence each: a step
  that failed, or a file converted before the import (an `.xls` goes through
  SheetJS first, and what that conversion drops cannot be listed). Empty when
  the report covers the whole file.
- `items`: one entry per kind, status and reason. `count` is the total;
  `places` lists at most 100 of them (`sheet`, `cell`, `part`, whichever
  apply).

## Statuses

- `converted`: in the document as it was in the file.
- `approximated`: shown or computed differently in Dynadoc, and written back as
  it was when the document is exported or saved to the Office format. Example:
  a formula that uses a defined name computes with the name written out, and
  the export writes `=B1*TauxTVA` and the name back.
- `lost`: not in the document, and not in a file exported or saved from it.

A save over the original file asks first when anything is `lost` or the
report is incomplete (`needsSaveConfirmation`). The panel after an import is
shown only when something is approximated or lost, or the report is
incomplete (`hasFidelityLoss`).

## Kinds

`formulas`, `definedNames`, `comments`, `images`, `shapes`, `textBoxes`,
`formControls`, `charts`, `tables`, `dataValidation`, `conditionalFormatting`,
`autoFilter`, `frozenPanes`, `printSettings`, `sparklines`, `slicers`,
`pivotCaches`, `externalLinks`, `protection`, `macros`, `hiddenSheets`,
`documentProperties` (custom properties, sensitivity labels included, and
custom XML parts), `otherParts` (a
package part the producer does not recognise, reported so the save warning
fails safe).

A producer may add a kind. A reader must keep items whose kind it does not
know and show them by their key. `parseImportFidelityReport` checks the
version, the statuses and the counts; it does not check `source.kind` or the
fields of `places`, which are only displayed.

## Where the reports are kept

**File > Import report** shows them again. The entry is there only when the
active document has a report, including one that lists only `converted` items.

- A sheet in a document: the sheet `assets/sheet/<name>.json` has its reports
  in `assets/import-report/<name>.json`. The file holds a list, oldest first:
  importing with "Replace all worksheets" starts it over, the other modes add
  to it. A document with several imported sheets shows all their reports in
  one panel. Deleting a sheet leaves its file on the drive, like the sheet's
  data, but its reports are no longer shown.
- Reports stay out of `assets/sheet`: when a published link cannot resolve the
  path of its sheet, it opens the first `.json` of that folder.
- An `.xlsx` in the spreadsheet viewer: nothing is written next to the user's
  file. The report is made again each time the file is opened, so after a save
  over the original it no longer lists what that save removed.

## What the .xlsx import keeps aside

fortune-sheet has no named ranges, array formulas or workbook-level data, so
the import keeps them in extra cell keys, which fortune-sheet keeps through
edits and the saved snapshot:

- `xlsxFormula` and `xlsxNames` on a cell whose formula uses defined names:
  the user's formula and the names it uses;
- `xlsxArray` on the first cell of an array formula: its range;
- `xlsxWorkbook` on the first sheet's A1: every defined name of the workbook
  (print areas and names used only by validation lists or charts included).

In the grid, the formula bar and the cell editor show `xlsxFormula` while the
cell still computes it, and a formula typed or edited with a name of the
workbook gets the same keys (`useDefinedNames.ts`).

The export (`restoreXlsxExport`) writes them back, unless the formula was
edited since. Clearing A1 with Delete removes the copy of the name list kept
there. The spreadsheet viewer, which saves over the original file, also holds
the list it imported outside the grid and always writes it back. "Export" in
a document gathers the names kept on every sheet, so exporting one sheet keeps
them; but in a document sheet, clearing A1 of the sheet that holds the list
still drops the names no formula uses. Names pointing at another workbook are
not written back, since the link to that workbook is not kept.

## Not done yet

- The places listed in the panel are text: clicking one does not select the
  cell.
- Duplicating a sheet from the outline does not copy its reports.
- Names do not follow inserted or deleted rows and columns: the name list keeps
  the references of the file. The formulas already in the sheet follow, and are
  then shown and exported with the names written out; a formula typed
  afterwards uses the reference of the file.
- Names do not follow a renamed sheet either: a name whose reference is on that
  sheet keeps the old sheet name. A formula typed with it afterwards gives
  `#NAME?`, and the export leaves the name out.
- A formula copied or filled to another cell keeps its names only if no other
  reference in it moves: `=TauxTVA*1000` does, while `=B1*TauxTVA`, whose `B1`
  becomes `C1`, is then shown and exported with its names written out.
- A formula that mixes a name and an `@variable` gives `#NAME?`, as does a name
  with a relative reference.
- The Word converter does not produce a report (#142).
