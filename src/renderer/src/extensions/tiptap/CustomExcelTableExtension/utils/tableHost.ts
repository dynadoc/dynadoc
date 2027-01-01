/** What the tables of an editor get from its document: the files and the variables. */
import { nodeApi } from '../../../../utils/shims/node'
import {
  areVariablesReady,
  getDocumentPlace,
  getVariable,
  getVariableId,
  onVariableChange,
  setVariable,
  VariableManipulatorUtils,
  type VariableValue
} from '../../CustomVarExtension/stores/variableManipulator'
import type { TableHost } from './tableDocuments'

const flat = (value: unknown): unknown => {
  if (!value || typeof value !== 'object') return value
  return 'value' in value ? (value as { value: unknown }).value : null
}

/** Null is for a text that is not a file of a document: its tables are only tables. */
export function tableHostOf(editorId: string | null): TableHost | null {
  // A side-by-side view shows parts of a file that has an editor of its own.
  if (!editorId || editorId.startsWith('pair-')) return null
  const place = getDocumentPlace(editorId)
  if (!place) return null
  return {
    ...place,
    readFile: async (file) => String(await nodeApi.fsPromises.readFile(file, 'utf-8')),
    isReady: () => areVariablesReady(editorId),
    variable: (name) => {
      const id = getVariableId(name, editorId)
      const raw = id ? (getVariable(id, editorId, false) as VariableValue | undefined) : undefined
      if (!id || raw === undefined) return null
      return { id, name: raw.name ?? name, value: flat(getVariable(id, editorId)) }
    },
    onVariable: (listen) => {
      const stop = onVariableChange((id: string, value: unknown) => listen(id, flat(value)))
      return () => void stop()
    },
    saveCell: (id, name, cell, value) => {
      const known = id ? (getVariable(id, editorId, false) as VariableValue | undefined) : undefined
      const text = value === null || value === undefined ? '' : String(value)
      if (known && known.value === text && known.tableCell === cell) return id
      // Its name is the one of the cell until it gets one.
      const isNamed = known && known.name !== known.tableCell
      const next = {
        ...known,
        type: VariableManipulatorUtils.VAR_TYPE.text,
        name: name ?? (isNamed ? known.name : cell),
        value: text,
        tableCell: cell,
        source: 'table'
      } as VariableValue
      return setVariable(id ?? next.name, next, editorId)
    }
  }
}
