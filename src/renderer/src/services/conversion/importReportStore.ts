import { nodeApi } from '../../utils/shims/node'
import { writeFileEnsuringDirAsync } from '../../utils/documentFileUtils'
import {
  parseStoredReports,
  reportsAfterImport,
  storedReportsPath,
  type ImportFidelityReport
} from './importFidelity'

// Where import reports are kept so File > Import report can show them again.
// A sheet of a document keeps them in a file of its own in the document folder
// (storedReportsPath). An .xlsx open in the spreadsheet viewer is not a document:
// its report is made again each time it opens, and only held here.

const viewerReports = new Map<string, ImportFidelityReport>()

export function rememberViewerReport(filePath: string, report: ImportFidelityReport | null): void {
  if (report) viewerReports.set(filePath, report)
  else viewerReports.delete(filePath)
}

async function readReports(file: string): Promise<ImportFidelityReport[]> {
  const content = await nodeApi.fsPromises.readFile(file, 'utf-8')
  return parseStoredReports(
    typeof content === 'string' ? content : new TextDecoder().decode(content)
  )
}

/** Keeps the report with the sheet it was imported into. A failure never fails the import. */
export async function storeSheetReport(
  sheetFile: string,
  report: ImportFidelityReport | null,
  replacesAll: boolean
): Promise<void> {
  try {
    const file = storedReportsPath(sheetFile)
    const exists = await nodeApi.fsPromises.exists(file)
    if (!exists && !report) return
    const stored = exists && !replacesAll ? await readReports(file) : []
    const reports = reportsAfterImport(stored, report, replacesAll)
    await writeFileEnsuringDirAsync(file, JSON.stringify(reports, null, 2), 'utf-8')
  } catch (error) {
    console.warn('[import report] could not be stored', error)
  }
}

/**
 * The reports of the file the viewer shows, or of the sheets of a document.
 * `sheetFiles` are the data files of the sheets the document holds now: the
 * reports of a sheet that was deleted stay on the drive but are not shown.
 */
export async function loadImportReports(
  documentPath: string,
  sheetFiles: string[]
): Promise<ImportFidelityReport[]> {
  const viewed = viewerReports.get(documentPath)
  if (viewed) return [viewed]
  try {
    const reports = await Promise.all(
      sheetFiles.map(async (sheetFile) => {
        const file = storedReportsPath(sheetFile)
        return (await nodeApi.fsPromises.exists(file)) ? readReports(file) : []
      })
    )
    return reports.flat()
  } catch (error) {
    console.warn('[import report] could not be read', error)
    return []
  }
}
