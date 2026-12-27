import {
  getEditorLanguage,
  getVariable,
  VariableManipulatorUtils
} from '../stores/variableManipulator'
import { displayVariableValue } from './sheetVariables.utils'
import { formatTextVariable } from './variableFormat.utils'
import { variableInLanguage } from './variableLanguage.utils'

type VariableLike = {
  value?: any
  rawValue?: any
}

export function inferVariableType(value: any, explicitType?: string): string {
  if (explicitType) return explicitType
  if (value == null) return 'null'
  if (Array.isArray(value)) return 'array'
  if (typeof value === 'object') return 'object'
  if (!isNaN(Number(value))) return 'number'
  if (typeof value === 'string' && value.includes('<p>')) {
    return VariableManipulatorUtils.VAR_TYPE.richtext
  }
  return typeof value
}

const TEXT_BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, pre, div'

/** The text of an HTML value, with a line break between its paragraphs. */
function stripHtml(value: string): string {
  if (!value || !value.includes('<')) return value
  const { body } = new DOMParser().parseFromString(value, 'text/html')
  body.querySelectorAll('br').forEach((br) => br.replaceWith('\n'))
  body.querySelectorAll(TEXT_BLOCKS).forEach((block) => {
    // A list item ends with the paragraph it holds: one break, not two.
    if (!block.querySelector(TEXT_BLOCKS)) block.after('\n')
  })
  return (body.textContent || '').trim()
}

export function getVariableDisplayValue(
  variable: VariableLike | null | undefined,
  // `language`: the variable's value in that language, when it has one.
  options?: { plainText?: boolean; language?: string }
): string {
  if (!variable) return ''
  variable = variableInLanguage(variable, options?.language)
  const raw = variable.rawValue || {}
  const type = raw.type ?? inferVariableType(variable.value)

  let value = ''
  if (type === VariableManipulatorUtils.VAR_TYPE.file) {
    value = raw.url || variable.value || ''
  } else if (type === VariableManipulatorUtils.VAR_TYPE.folder) {
    value = raw.url || variable.value || ''
  } else if (type === VariableManipulatorUtils.VAR_TYPE.richtext) {
    value = raw.value ?? variable.value ?? ''
  } else if (type === VariableManipulatorUtils.VAR_TYPE.ai) {
    value = raw.value ?? variable.value ?? ''
  } else if (type === VariableManipulatorUtils.VAR_TYPE.text) {
    // Prefer keeping an editable/display formula (e.g. A1 refs) when internal storage
    // uses UUID brace refs for evaluation.
    if (typeof raw.displayFormula === 'string' && raw.displayFormula.trim()) {
      value = raw.displayFormula
    } else {
    value = formatTextVariable(raw, variable.value || raw.value) as string
    }
  } else if (type === VariableManipulatorUtils.VAR_TYPE.datetime) {
    value = VariableManipulatorUtils.formatDateTimeValue(
      raw.value ?? variable.value,
      raw.format,
      raw.autoUpdate
    ) as string
  } else {
    value = variable.value ?? raw.value ?? ''
  }

  const output = String(value ?? '')
  return options?.plainText ? stripHtml(output) : output
}

/** A variable's text in an editor, in the language that editor's text is in. */
export function displayVariableIn(
  nameOrId: string,
  editorId: string,
  options?: { plainText?: boolean }
): string {
  return getVariableDisplayValue(
    { value: getVariable(nameOrId, editorId), rawValue: getVariable(nameOrId, editorId, false) },
    { ...options, language: getEditorLanguage(editorId) }
  )
}

/** What replaces a chip in an exported document: the text the chip shows. */
export function staticVariableText(nameOrId: string, editorId: string | null): string {
  const value = getVariable(nameOrId, editorId)
  const rawValue = getVariable(nameOrId, editorId, false) as
    | { type?: string; value?: unknown; format?: string }
    | undefined
  if (rawValue === undefined || rawValue === null) return '#REF!'
  // The value of a spreadsheet cell.
  if (typeof rawValue !== 'object') return String(displayVariableValue(value) ?? '#REF!')
  if (rawValue.type !== VariableManipulatorUtils.VAR_TYPE.text) {
    return displayVariableIn(nameOrId, editorId, { plainText: true })
  }
  const shown = variableInLanguage({ value, rawValue }, getEditorLanguage(editorId))
  return String(formatTextVariable(shown.rawValue, shown.value) ?? '')
}
