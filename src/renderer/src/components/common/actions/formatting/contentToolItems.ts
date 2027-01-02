/** The dynadoc tools of the ribbon: variables, protection, visibility and limits. */
import GenericFormattingComponent from './GenericFormattingComponent.svelte'
import Layout from '../../layout/layout'
import { GenericFormatingEditorCommands } from './commands/GenericFormatingEditorCommands.svelte'
import { openPane } from '../../../../services/view/documentView'
import {
  addNote,
  askCondition,
  coverAllAgain,
  coverSelection,
  hasText,
  hideSelection,
  isOnProtected,
  openProtection,
  removeProtection,
  toggleReaderPreview
} from '../../../../services/contentTools'

const _ = (key: string): string => key
const icon = (name: string, size = 20): string =>
  `<i class="ph-light ${name}" style="font-size: ${size}px"></i>`
const small = (name: string): string => icon(name, 17)

const noText = (): boolean => !hasText()
const noVariable = (): boolean => !GenericFormatingEditorCommands.hasVariableSelection()

const separator = { __type: 'separator' }

const tool = (
  label: string,
  name: string,
  description: string,
  onClick: () => unknown,
  items?: Record<string, unknown>[]
): { component: typeof GenericFormattingComponent; props: Record<string, unknown> } => ({
  component: GenericFormattingComponent,
  props: {
    __icon: icon(name),
    __label: label,
    __description: description,
    __onClick: onClick,
    ...(items
      ? {
          __layout: Layout.LAYOUT.SELECT,
          __selectData: [],
          __selectDataProps: { __items: items }
        }
      : { __layout: Layout.LAYOUT.ROW })
  }
})

export const contentToolItems = {
  VariableSelect: tool(
    _('Variable'),
    'ph-brackets-curly',
    _('Make the selection a variable, or insert one: change it once, and it changes everywhere.'),
    () =>
      hasText()
        ? GenericFormatingEditorCommands.setVariableCurrent()
        : GenericFormatingEditorCommands.insertVariable(),
    [
      {
        __icon: small('ph-plus-circle'),
        __label: _('Insert a variable…'),
        __onClick: () => GenericFormatingEditorCommands.insertVariable()
      },
      {
        __icon: small('ph-brackets-curly'),
        __label: _('Make the selection a variable…'),
        __disabled: noText,
        __onClick: () => GenericFormatingEditorCommands.setVariableCurrent()
      },
      {
        __icon: small('ph-copy-simple'),
        __label: _('The same, everywhere in the text…'),
        __disabled: noText,
        __onClick: () => GenericFormatingEditorCommands.setVariableAllOccurrences()
      },
      separator,
      {
        __icon: small('ph-list-dashes'),
        __label: _('All variables and their values'),
        __onClick: () => openPane('variablesManager')
      },
      separator,
      {
        __icon: small('ph-text-t'),
        __label: _('Back to plain text'),
        __tooltip: _('Select a variable to enable'),
        __disabled: noVariable,
        __onClick: () => GenericFormatingEditorCommands.unsetVariableCurrent()
      },
      {
        __icon: small('ph-text-align-left'),
        __label: _('Back to plain text everywhere'),
        __tooltip: _('Select a variable to enable'),
        __disabled: noVariable,
        __onClick: () => GenericFormatingEditorCommands.unsetVariableAllOccurrences()
      },
      {
        __icon: small('ph-trash'),
        __label: _('Delete Variable'),
        __tooltip: _('Select a variable to enable'),
        __disabled: noVariable,
        __onClick: () => GenericFormatingEditorCommands.deleteVariableCurrent()
      }
    ]
  ),

  SecuredContent: tool(
    _('Protect'),
    'ph-shield-check',
    _('Encrypt the selection with a password, or cover it.'),
    () => openProtection('text'),
    [
      {
        __icon: small('ph-lock-key'),
        __label: _('With a password…'),
        __onClick: () => openProtection('text')
      },
      { __type: 'header', __label: _('Cover without a password') },
      {
        __icon: small('ph-lock-simple'),
        __label: _('Lock'),
        __onClick: () => coverSelection('lock')
      },
      {
        __icon: small('ph-drop-half'),
        __label: _('Blur'),
        __onClick: () => coverSelection('blur')
      },
      {
        __icon: small('ph-rectangle'),
        __label: _('Black out'),
        __onClick: () => coverSelection('hidden')
      },
      separator,
      {
        __icon: small('ph-shield-slash'),
        __label: _('Remove protection'),
        __tooltip: _('Select a protected text to enable'),
        __disabled: () => !isOnProtected(),
        __onClick: removeProtection
      },
      {
        __icon: small('ph-lock'),
        __label: _('Cover all again'),
        __onClick: coverAllAgain
      },
      separator,
      {
        __icon: small('ph-pencil-simple-slash'),
        __label: _('Restrict Editing'),
        __onClick: () => openProtection('document')
      }
    ]
  ),

  ProgrammingStyleComment: tool(
    _('Visibility'),
    'ph-eye-slash',
    _('Hide the selection from readers: it is not printed or exported.'),
    hideSelection,
    [
      {
        __icon: small('ph-eye-slash'),
        __label: _('Hide the selection'),
        __disabled: noText,
        __onClick: hideSelection
      },
      {
        __icon: small('ph-git-branch'),
        __label: _('Show it only when…'),
        __disabled: noText,
        __onClick: askCondition
      },
      { __type: 'header', __label: _('Notes for the authors') },
      { __icon: small('ph-note'), __label: _('Note'), __onClick: () => addNote('note') },
      { __icon: small('ph-check-square'), __label: _('To do'), __onClick: () => addNote('todo') },
      { __icon: small('ph-warning'), __label: _('To fix'), __onClick: () => addNote('fixme') },
      separator,
      {
        __icon: small('ph-eye'),
        __label: _('See it as a reader, on or off'),
        __onClick: toggleReaderPreview
      }
    ]
  ),

  ConditionalText: tool(
    _('Show when…'),
    'ph-git-branch',
    _('Show the selection only when a variable has a value.'),
    askCondition
  ),
  ReaderPreview: tool(
    _('As a reader'),
    'ph-eye',
    _('Show or hide the notes and the texts that readers do not get.'),
    toggleReaderPreview
  ),
  VariablesPane: tool(
    _('All variables'),
    'ph-list-dashes',
    _('The variables of this document, and their values.'),
    () => openPane('variablesManager')
  ),
  DocumentLimits: tool(
    _('Limits'),
    'ph-gauge',
    _('The least and the most words, pages or pictures this document may have.'),
    () => openPane('limitationManager')
  ),
  RestrictEditing: tool(
    _('Restrict Editing'),
    'ph-pencil-simple-slash',
    _('Let people only read, comment or suggest.'),
    () => openProtection('document')
  )
}
