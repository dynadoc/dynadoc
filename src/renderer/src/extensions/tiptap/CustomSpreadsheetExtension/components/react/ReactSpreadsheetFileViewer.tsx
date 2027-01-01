import { createRoot } from 'react-dom/client'
import { Workbook } from '@fortune-sheet/react'
import '@fortune-sheet/react/dist/index.css'
import '../../libs/fortune-sheet/direction.css'
import React, { useEffect, useMemo, useRef, useState } from 'react'

import Platform from '../../../../../libs/platform'
import EditorHelpers from '../../../../../utils/EditorHelpers'
import { nodeApi } from '../../../../../utils/shims/node'
import { openConfirmModal } from '../../../../../stores/confirmModal.store'
import { openAlertModal } from '../../../../../stores/alertModal.store'
import {
  describeLostItems,
  hasFidelityLoss,
  needsSaveConfirmation,
  type ImportFidelityReport
} from '../../../../../services/conversion/importFidelity'
import { showImportFidelityReport } from '../../../../../services/conversion/importFidelityToast'
import { fitGridToHost } from '../../utils/fitGridToHost'
import { keepCopyOutside } from '../../../../../services/clipboard/sheetClipboard'
import { GRID_LANGUAGE } from '../../utils/gridLanguage'
import { rememberViewerReport } from '../../../../../services/conversion/importReportStore'
import {
  importXlsxFile,
  withDefinedNamesRestored
} from '../../../../../services/conversion/xlsxImport'
import {
  collectKeptNames,
  type XlsxDefinedName
} from '../../../../../services/conversion/xlsxImportFidelity'
import { prepareSheetsForExport } from '../../../../../services/export/spreadsheetExportCells'
import { withInitialSelection } from '../../utils/initialSelection'
import { useCellEditorCaret } from './useCellEditorCaret'
import { useDefinedNames } from './useDefinedNames'
// const fs = nodeApi.fs
// const path = nodeApi.path

// Room on the right for the "Convert to Dynadoc" button, which floats there.
// The viewer is dark in both themes, so the bars do not take the page's colour.
const barStyle: React.CSSProperties = {
  flex: 'none',
  padding: '6px 160px 6px 10px',
  fontSize: 12,
  color: '#e2e8f0'
}

function ReactSpreadsheetFileViewer({ filePath, readOnly = false }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<any>(null)
  const [sheets, setSheets] = useState<any[]>([])
  const [key, setKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const saveTimerRef = useRef<any>(null)
  const filePathRef = useRef<string>(filePath)
  const fileTypeRef = useRef<'xlsx' | 'csv'>('xlsx')
  // What the import could not keep: saving over the original file would
  // remove it from there too, so the first save asks. "Keep the original"
  // pauses saving, and a bar offers to save over it or to a copy.
  const reportRef = useRef<ImportFidelityReport | null>(null)
  const decisionRef = useRef<'unknown' | 'overwrite' | 'paused'>('unknown')
  const promptRef = useRef<Promise<boolean> | null>(null)
  const [paused, setPaused] = useState<string | null>(null)
  const [savingTo, setSavingTo] = useState<string | null>(null)
  // The defined names the import read, held outside the grid: clearing A1
  // (where the sheet keeps its copy) must not drop them from the saved file.
  const namesRef = useRef<XlsxDefinedName[]>([])
  // The workbook API of the last edit, for the save that runs on close,
  // when the Workbook ref is already gone.
  const lastWorkbookRef = useRef<any>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const beforeUpdateCell = useDefinedNames({
    workbookRef: sheetRef,
    containerRef: gridRef,
    ready: !loading && !error,
    readOnly,
    baseNamesRef: namesRef
  })
  const sheetHooks = useMemo(() => ({ beforeUpdateCell }), [beforeUpdateCell])

  const toBuffer = (input: any) => {
    if (!input) return Buffer.from([])
    if (Buffer.isBuffer(input)) return input
    if (input instanceof Uint8Array) return Buffer.from(input)
    if (input instanceof ArrayBuffer) return Buffer.from(new Uint8Array(input))
    if (ArrayBuffer.isView(input)) return Buffer.from(input.buffer as ArrayBuffer)
    if (typeof input === 'string') {
      const trimmed = input.trim()
      if (!trimmed) return Buffer.from([])
      const isBase64 = /^[A-Za-z0-9+/=\r\n]+$/.test(trimmed) && trimmed.length % 4 === 0
      try {
        return Buffer.from(trimmed, isBase64 ? 'base64' : 'utf8')
      } catch {
        return Buffer.from(trimmed, 'utf8')
      }
    }
    try {
      return Buffer.from(input)
    } catch {
      return Buffer.from([])
    }
  }

  const applySheets = (nextSheets: any[]) => {
    setSheets(withInitialSelection(JSON.parse(JSON.stringify(nextSheets))))
  }

  const ensureWorkbookKey = () => setKey((k) => k + 1)

  const mayOverwrite = async (closing: boolean): Promise<boolean> => {
    const report = reportRef.current
    if (!report || !needsSaveConfirmation(report)) return true
    if (decisionRef.current !== 'unknown') return decisionRef.current === 'overwrite'
    // Nobody can answer once the viewer is closed: the original stays as it is.
    if (closing) return false
    if (!promptRef.current) {
      const lost = describeLostItems(report)
      const fromXls = report.source.kind === 'xls'
      promptRef.current = openConfirmModal({
        title: 'Save over the original file?',
        message: [
          `Saving writes your changes into ${report.source.name}`,
          fromXls ? ', as an .xlsx workbook,' : '',
          lost ? ` and removes from it what the import could not keep (${lost}).` : '.',
          report.unavailable.length
            ? ` The import report is incomplete, so more may be removed: ${report.unavailable.join('; ')}.`
            : '',
          ' Keep the original to leave the file as it is; you can then save to a copy.'
        ].join(''),
        confirmText: 'Save',
        cancelText: 'Keep the original',
        destructive: true
      }).then((answer: unknown) => answer === true)
    }
    const answer = await promptRef.current
    promptRef.current = null
    decisionRef.current = answer ? 'overwrite' : 'paused'
    if (!answer) setPaused(`Changes are not saved to ${report.source.name}.`)
    return answer
  }

  // "Book (copy).xlsx", or "Book (copy 2).xlsx" and so on when that exists.
  const freeCopyPath = async (original: string): Promise<string> => {
    const dir = nodeApi.path.dirname(original)
    const base = nodeApi.path.basename(original).replace(/\.(xlsx|xls|csv)$/i, '')
    for (let n = 1; ; n++) {
      const candidate = nodeApi.path.join(dir, `${base} (copy${n > 1 ? ` ${n}` : ''}).xlsx`)
      const taken = await Promise.resolve(nodeApi.fsPromises.exists?.(candidate)).catch(() => false)
      if (!taken) return candidate
    }
  }

  // On the web the copy goes next to the original. The desktop app may only write
  // files the user named, so there the user says where; null when they cancel.
  const chooseCopyPath = async (original: string): Promise<string | null> => {
    const suggested = await freeCopyPath(original)
    if (!Platform.isDesktopPlatform) return suggested
    return window.api.saveDialogFile({
      title: 'Save a copy',
      defaultPath: suggested,
      filters: [{ name: 'Excel Workbook', extensions: ['xlsx'] }]
    })
  }

  /** Returns whether the file was written. */
  const saveNow = async (closing = false): Promise<boolean> => {
    try {
      const workbook = sheetRef.current || lastWorkbookRef.current
      if (!workbook) return false
      let target = filePathRef.current
      let savedToCopy = false
      if (!(await mayOverwrite(closing))) {
        // Closed while the original is not to be overwritten (nobody answered
        // yet, or "Keep the original"): keep the edits in a copy.
        if (!closing) return false
        const copy = await chooseCopyPath(filePathRef.current)
        if (!copy) return false
        target = copy
        savedToCopy = true
      }
      const { transformFortuneToExcel } = await import('@corbe30/fortune-excel')
      const fileType = savedToCopy ? 'xlsx' : fileTypeRef.current
      const ref = {
        current: {
          ...workbook,
          getAllSheets: () => prepareSheetsForExport(workbook.getAllSheets?.() || [], fileType)
        }
      }
      const blob = await transformFortuneToExcel(
        ref,
        fileType as Parameters<typeof transformFortuneToExcel>[1],
        false
      )
      let bytes: Uint8Array = new Uint8Array(await blob.arrayBuffer())
      if (fileType === 'xlsx') {
        const restored = await withDefinedNamesRestored(
          bytes,
          workbook.getAllSheets?.() || [],
          namesRef.current
        )
        if (!restored.restored && reportRef.current && !savedToCopy) {
          // Saving now would write the names out for good in the user's file.
          decisionRef.current = 'paused'
          setPaused(
            `Changes are not saved to ${reportRef.current.source.name}: its defined names and array formulas could not be written back.`
          )
          return false
        }
        bytes = restored.bytes
      }
      // Bytes on desktop, base64 on web (the bridge would write a Buffer as its printed form).
      await EditorHelpers.writeBinaryFileEnsuringDirAsync(target, bytes)
      setPaused(null)
      if (savedToCopy) {
        void openAlertModal({
          title: 'Changes saved to a copy',
          message: `The spreadsheet was closed before its changes could be saved over ${nodeApi.path.basename(filePathRef.current)}. They are in ${nodeApi.path.basename(target)}; the original is left as it was.`
        })
      }
      return true
    } catch (err) {
      console.warn('Failed to save spreadsheet file', err)
      const message = `Changes could not be saved to ${nodeApi.path.basename(filePathRef.current)}.`
      if (closing) void openAlertModal({ title: 'Changes not saved', message })
      else setPaused(message)
      return false
    }
  }

  const saveOverOriginal = () => {
    decisionRef.current = 'overwrite'
    setPaused(null)
    void saveNow()
  }

  const saveCopy = async () => {
    const original = filePathRef.current
    const copy = await chooseCopyPath(original)
    if (!copy) return
    if (copy === original) {
      saveOverOriginal()
      return
    }
    const before = { type: fileTypeRef.current, decision: decisionRef.current }
    filePathRef.current = copy
    fileTypeRef.current = 'xlsx'
    decisionRef.current = 'overwrite'
    if (!(await saveNow())) {
      // The bar stays, and says that the copy was not saved.
      filePathRef.current = original
      fileTypeRef.current = before.type
      decisionRef.current = before.decision
      return
    }
    setSavingTo(
      `Saving to ${nodeApi.path.basename(copy)}; ${nodeApi.path.basename(original)} is left as it was.`
    )
  }

  const scheduleSave = () => {
    if (readOnly) return
    if (!sheetRef.current || !filePathRef.current) return
    lastWorkbookRef.current = sheetRef.current
    clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null
      void saveNow()
    }, 800)
  }

  // Flush a pending save when the viewer is closed so the last edits
  // are not lost to the debounce window.
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
        if (!readOnly && lastWorkbookRef.current && filePathRef.current) void saveNow(true)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!filePath) return
    let cancelled = false

    const load = async () => {
      try {
        setLoading(true)
        setError(null)

        let data: any
        // Use readAssetBlob for binary safety on web/mobile
        if (nodeApi.fsPromises?.readAssetBlob) {
          try {
            const result = await nodeApi.fsPromises.readAssetBlob(filePath)
            if (result?.blob) data = result.blob
          } catch (err) {
            console.warn('[SpreadsheetViewer] readAssetBlob failed', err)
          }
        }

        if (!data) {
          try {
            const buffer = await nodeApi.fsPromises.readFile(filePath)
            data = toBuffer(buffer)
          } catch (err) {
            console.warn('[SpreadsheetViewer] readFileSync failed', err)
          }
        }

        if (!data) {
          throw new Error('Unable to read file data')
        }

        const buffer = data instanceof Blob ? Buffer.from(await data.arrayBuffer()) : data
        const fileName = String(filePath).split(/[\\/]/).pop() || 'spreadsheet.xlsx'
        const ext = (fileName.split('.').pop() || '').toLowerCase()
        fileTypeRef.current = ext === 'csv' ? 'csv' : 'xlsx'

        // fortune-excel first, exceljs if it fails; formulas, defined names and
        // comments come from exceljs either way, and an .xls is converted there
        // (services/conversion/xlsxImport.ts). No workbook ref: the widths and
        // heights are in each sheet's config, which the Workbook reads on mount.
        const file = new File([buffer], fileName, {
          type:
            ext === 'csv'
              ? 'text/csv'
              : ext === 'xls'
                ? 'application/vnd.ms-excel'
                : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        })
        const result = await importXlsxFile(
          file,
          () => `sheet-${Math.random().toString(36).slice(2, 10)}`
        )
        const imported = JSON.parse(JSON.stringify(result.sheets))
        if (cancelled) return
        reportRef.current = result.report
        rememberViewerReport(filePath, result.report)
        namesRef.current = collectKeptNames(result.sheets)
        setSavingTo(null)
        decisionRef.current = 'unknown'
        setPaused(null)
        if (!readOnly && result.report && hasFidelityLoss(result.report)) {
          showImportFidelityReport(result.report)
        }

        if (!cancelled) applySheets(imported)
      } catch (err) {
        console.error('[SpreadsheetViewer] Load failed', err)
        if (!cancelled) setError('Failed to parse the Excel file.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    load()

    return () => {
      cancelled = true
    }
  }, [filePath])

  // The grid's own box, which gets shorter when a bar shows above it.
  useEffect(keepCopyOutside, [])
  useEffect(() => fitGridToHost(gridRef.current), [loading, error])

  useCellEditorCaret(hostRef, !readOnly)

  return (
    <div
      ref={hostRef}
      className="react-spreadsheet-file-viewer"
      style={{ display: 'flex', flexDirection: 'column' }}
      // FortuneSheet only supports LTR layout: keep it LTR under an RTL page
      dir="ltr"
      tabIndex={0}
      onPointerDownCapture={(event) => {
        if (readOnly) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
      onKeyDownCapture={(event) => {
        if (readOnly) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
      onContextMenu={(event) => {
        if (readOnly) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
    >
      {paused && !readOnly ? (
        <div
          className="react-spreadsheet-file-paused"
          role="alert"
          style={{
            ...barStyle,
            display: 'flex',
            gap: 8,
            alignItems: 'center',
            background: '#fef3c7',
            color: '#78350f'
          }}
        >
          <span>{paused}</span>
          <button type="button" className="btn btn-xs" onClick={saveOverOriginal}>
            Save over the original
          </button>
          <button type="button" className="btn btn-xs" onClick={() => void saveCopy()}>
            Save a copy
          </button>
        </div>
      ) : null}
      {savingTo && !readOnly ? (
        <div className="react-spreadsheet-file-saving-to" role="status" style={barStyle}>
          {savingTo}
        </div>
      ) : null}
      {loading ? (
        <div className="react-spreadsheet-file-loading">Loading spreadsheet…</div>
      ) : error ? (
        <div className="react-spreadsheet-file-loading">{error}</div>
      ) : (
        // A box of its own, below the bars. app.css, which comes with the sheet
        // editor, places every grid at the top of the nearest positioned box:
        // without this one the grid covers the bars.
        <div ref={gridRef} style={{ position: 'relative', flex: '1 1 0', minHeight: 0 }}>
          <Workbook
            key={key}
            ref={sheetRef}
            lang={GRID_LANGUAGE}
            data={sheets.length ? sheets : [{ id: 'sheet-1', name: 'Sheet1', celldata: [] }]}
            allowEdit={!readOnly}
            showToolbar={!readOnly}
            showFormulaBar={!readOnly}
            hooks={sheetHooks}
            onOp={() => scheduleSave()}
          />
        </div>
      )}
    </div>
  )
}

class ReactSpreadsheetFileViewerElement extends HTMLElement {
  _filePath = ''
  _readOnly = false
  _container: HTMLDivElement | null = null
  _root: ReturnType<typeof createRoot> | null = null

  static get observedAttributes() {
    return ['file-path', 'read-only']
  }

  connectedCallback() {
    // Re-attached before the deferred disconnect cleanup ran
    if (this._root) return

    const filePath = this.getAttribute('file-path') || ''
    const readOnlyAttr = this.getAttribute('read-only')
    const readOnly = readOnlyAttr !== null && readOnlyAttr !== 'false' && readOnlyAttr !== '0'

    this._filePath = filePath
    this._readOnly = readOnly

    this._container = document.createElement('div')
    this._container.style.width = '100%'
    this._container.style.height = '100%'
    this.appendChild(this._container)

    this._root = createRoot(this._container)
    this._render(this._filePath, this._readOnly)
  }

  disconnectedCallback() {
    // Deferred unmount so ProseMirror drag re-attachments don't tear the
    // viewer down; on a real close this runs React effect cleanups
    // (flushing the pending save) and releases the React root.
    setTimeout(() => {
      if (this.isConnected) return
      const root = this._root
      const container = this._container
      this._root = null
      this._container = null
      root?.unmount()
      container?.remove()
    }, 0)
  }

  attributeChangedCallback(name, _oldValue, newValue) {
    if (!this._root) return
    if (name === 'file-path') {
      this._filePath = newValue || ''
    }
    if (name === 'read-only') {
      const readOnlyAttr = this.getAttribute('read-only')
      this._readOnly = readOnlyAttr !== null && readOnlyAttr !== 'false' && readOnlyAttr !== '0'
    }
    this._render(this._filePath, this._readOnly)
  }

  _render(filePath, readOnly) {
    this._root.render(
      <ReactSpreadsheetFileViewer
        key={`${filePath}-${readOnly ? 'ro' : 'rw'}`}
        filePath={filePath}
        readOnly={readOnly}
      />
    )
  }
}

customElements.define('react-spreadsheet-file-viewer', ReactSpreadsheetFileViewerElement)
