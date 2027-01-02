/** The conditional texts of a document that is open, with its variables. */
import { _$_documentEditorsList } from '../../../stores/editor.store'
import {
  getVariable,
  listVariables,
  onVariableChange
} from '../CustomVarExtension/stores/variableManipulator'
import { CustomConditionExtension } from './CustomConditionExtension'

const activeId = (): string => _$_documentEditorsList.getActiveSync()?.id ?? ''

export const valueOfVariable = (name: string, editorId = activeId()): unknown =>
  getVariable(name, _$_documentEditorsList.getItem(editorId) ? editorId : activeId())

export function variableNames(): string[] {
  const editor = _$_documentEditorsList.getActiveSync()
  if (!editor) return []
  const names = listVariables([], editor).flatMap(({ name, rawValue }) => {
    const raw = rawValue as { name?: string; type?: string } | undefined
    return raw?.type === 'spreadsheet' ? [] : [raw?.name || name]
  })
  return [...new Set(names)].sort((a, b) => a.localeCompare(b))
}

export const conditionText = (
  editorId: string
): ReturnType<typeof CustomConditionExtension.configure> =>
  CustomConditionExtension.configure({
    valueOf: (name) => valueOfVariable(name, editorId),
    onVariables: (listener) => {
      const stop = onVariableChange(listener)
      window.addEventListener('dynadoc:variables:change', listener)
      return () => {
        stop?.()
        window.removeEventListener('dynadoc:variables:change', listener)
      }
    }
  })
