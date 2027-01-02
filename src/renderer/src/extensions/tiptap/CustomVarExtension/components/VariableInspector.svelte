<script lang="ts">
  import { _ } from 'svelte-i18n'

  import { debounce } from 'lodash'
  import { NodeSelection, TextSelection } from 'prosemirror-state'
  import {
    listVariables,
    defineVariable,
    setVariable,
    deleteVariable,
    renameVariable,
    undoLastDelete,
    redoLastDelete,
    onVariableChange,
    loadAndDefineVariables,
    loadStacks,
    validateFormulaInput,
    type Variable,
    VariableManipulatorUtils,
    isVariableSyncInProgress,
    listDocumentLanguages,
    setDocumentLanguage
  } from '../stores/variableManipulator'
  import { get } from 'svelte/store'
  import TiptapModalEditor from './TiptapModalEditor.svelte'
  import { _$_documentEditorsList, _$_wysiwygEditorsList } from '../../../../stores/editor.store'
  import type { DocumentEditorModel } from '../../../../models/Document'
  import EditorCommonUtils from '../../../../utils/common.utils'
  import { runAI } from '../../CustomAIExtension/utils/utils'
  import { getVariableDisplayValue } from '../utils/variableDisplay.utils'
  import { isTranslatableType } from '../utils/variableLanguage.utils'
  import LanguageSelect from './LanguageSelect.svelte'
  import VariableTranslationsEditor from './VariableTranslationsEditor.svelte'
  import { openConfirmModal } from '../../../../stores/confirmModal.store'
  import { openAlertModal } from '../../../../stores/alertModal.store'
  import toast from 'svelte-hot-french-toast'
  import VariableFormatPicker from './VariableFormatPicker.svelte'
  import VariableCodexInput from './VariableCodexInput.svelte'
  import PaneHead from '../../../../components/sideBar/secondarySideBar/components/PaneHead.svelte'
  import type { Editor } from '@tiptap/core'
  import InfoPopover from '../../../../components/common/info/InfoPopover.svelte'
  import { formatSpreadsheetRefName } from '../utils/utils'
  import { CustomVarExtensionProps } from '../utils/common.utils'
  import { confirmLeavingOrganization } from '../utils/organizationGuard'
  import { organizationWritable } from '../stores/scopes/organizationScope'
  import Platform from '../../../../libs/platform'
  import { folderOfDocument } from '../suggestions/readFolder'
  import { openVariableSuggestions } from '../suggestions/suggestions.store'

  let _vars: Variable[] = $state([])
  let _search = $state('')
  let _newVariable: Variable = $state({ name: '', value: '', rawValue: {} })
  let _newType: string = $state(VariableManipulatorUtils.VAR_TYPE.text)
  let _newVariableFormat: string = $state(VariableManipulatorUtils.EXCEL_FORMATS.GENERAL)
  let _newVariableAutoUpdate: boolean = $state(false)
  let _showRichEditor = $state(false)
  let _isRichTextVariableEditing = $state(false)
  let _editingVar = $state(null)
  let _nameError = $state('')
  let _showAdvancedNew = $state(false)
  let _newAliases = $state('')
  let _newDescription = $state('')
  let _newVisibility = $state('package')
  let _expandedAdvancedVarId = $state<string | null>(null)
  let _usageCounts = $state(new Map<string, number>())
  let _sourceFilter = $state<'all' | 'user' | 'ai' | 'unused'>('all')
  /** The values alone, as a form to fill in. */
  let _isFilling = $state(false)
  const watchCallerId = 'var-inspector'
  // const hasYjsVarStore = () => Boolean((window as any)?._varStore)

  const activeDocumentEditorStore = _$_documentEditorsList.getActive()
  let _activeDocumentEditor: DocumentEditorModel = $state(null)
  // From the store: _activeDocumentEditor only follows a change of document.
  let _documentLanguage = $derived($activeDocumentEditorStore?.document?.config?.language || '')
  let _documentLanguages = $derived(
    $activeDocumentEditorStore ? listDocumentLanguages($activeDocumentEditorStore) : []
  )

  const getDisplayName = (v: Variable) => {
    const base = v?.rawValue?.name || v?.name || ''
    const type = v?.rawValue?.type ?? getType(v?.value)
    if (type !== VariableManipulatorUtils.VAR_TYPE.spreadsheet) return base

    const sheetRef = typeof base === 'string' ? base : ''
    const stripped = formatSpreadsheetRefName(sheetRef)
    if (stripped !== sheetRef) return stripped

    if (typeof v?.rawValue?.value === 'string') {
      const fromValue = formatSpreadsheetRefName(v.rawValue.value)
      if (fromValue !== v.rawValue.value) return fromValue
    }

    return base
  }
  const isTableCellVariable = (v: Variable) =>
    Boolean(v?.rawValue?.nodeId) &&
    Number.isFinite(v?.rawValue?.row) &&
    Number.isFinite(v?.rawValue?.col)
  const getAliases = (v: Variable) =>
    Array.isArray(v?.rawValue?.aliases) ? v.rawValue.aliases : []
  const listToInput = (value?: string[] | null) =>
    Array.isArray(value) ? value.filter(Boolean).join(', ') : ''
  const parseListInput = (value: string) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  const getVarKey = (v: Variable) => v?.name || v?.id || v?.rawValue?.name || v?.rawValue?.id || ''

  const getUsageKey = (v: Variable) => v?.rawValue?.name || v?.name || ''
  const getVarSource = (v: Variable) => v?.rawValue?.source || 'user'
  const isAiVar = (v: Variable) => getVarSource(v) === 'ai'

  const escapeSelectorValue = (value: string) => {
    if (typeof window !== 'undefined' && (window as any).CSS?.escape) {
      return (window as any).CSS.escape(value)
    }
    return value.replace(/"/g, '\\"')
  }

  let _draftValues = $state(new Map<string, string>())
  let _draftNames = $state(new Map<string, string>())

  const _entryStore = _$_wysiwygEditorsList.getActive()
  const _translationStore = _$_documentEditorsList.getActiveTranslation()
  /** The text on display, a translation included. */
  const _editor = $derived.by((): Editor | null => {
    void [$_entryStore, $activeDocumentEditorStore, $_translationStore]
    return (_$_wysiwygEditorsList.getDisplayedEntry()?.editor as Editor) ?? null
  })

  // Uses are counted again a moment after the text changed.
  $effect(() => {
    const editor = _editor
    if (!editor || editor.isDestroyed) return undefined
    const count = debounce(updateUsageCounts, 300)
    count()
    editor.on('update', count)
    return () => editor.off('update', count)
  })

  const updateUsageCounts = () => {
    const viewDom = _editor?.isDestroyed ? null : _editor?.view?.dom
    if (!viewDom) {
      _usageCounts = new Map()
      return
    }
    const next = new Map<string, number>()
    viewDom.querySelectorAll('[data-variable]').forEach((node) => {
      const name = (node as HTMLElement).dataset?.variable
      if (!name) return
      next.set(name, (next.get(name) || 0) + 1)
    })
    _usageCounts = next
  }

  const getUsageCount = (v: Variable) => {
    const key = getUsageKey(v)
    if (!key) return 0
    return _usageCounts.get(key) || 0
  }

  const getDraftValue = (v: Variable) => {
    const key = getVarKey(v)
    if (key && _draftValues.has(key)) return _draftValues.get(key)
    return String(v?.rawValue?.value ?? v?.value ?? '')
  }

  const setDraftValue = (v: Variable, value: string) => {
    const key = getVarKey(v)
    if (!key) return
    const next = new Map(_draftValues)
    next.set(key, value)
    _draftValues = next
  }

  const clearDraftValue = (v: Variable) => {
    const key = getVarKey(v)
    if (!key || !_draftValues.has(key)) return
    const next = new Map(_draftValues)
    next.delete(key)
    _draftValues = next
  }

  const getDraftName = (v: Variable) => {
    const key = getVarKey(v)
    if (key && _draftNames.has(key)) return _draftNames.get(key)
    return getDisplayName(v)
  }

  const setDraftName = (v: Variable, value: string) => {
    const key = getVarKey(v)
    if (!key) return
    const next = new Map(_draftNames)
    next.set(key, value)
    _draftNames = next
  }

  const clearDraftName = (v: Variable) => {
    const key = getVarKey(v)
    if (!key || !_draftNames.has(key)) return
    const next = new Map(_draftNames)
    next.delete(key)
    _draftNames = next
  }

  const isDuplicateName = (candidate: string, currentId: string) => {
    const name = candidate.toLowerCase()
    return _vars.some((v) => {
      if (v.name === currentId) return false
      const display = getDisplayName(v).toLowerCase()
      return display === name
    })
  }

  const commitRename = async (v: Variable, rawInput: string, inputEl?: HTMLInputElement) => {
    if (isTableCellVariable(v)) return
    const currentName = getDisplayName(v)
    const nextName = rawInput.trim()

    if (!nextName) {
      await openAlertModal({
        title: $_('Variable'),
        message: $_('Please enter a variable name.')
      })
      setDraftName(v, currentName)
      inputEl && (inputEl.value = currentName)
      inputEl?.focus()
      return
    }

    if (nextName !== currentName && isDuplicateName(nextName, v.name)) {
      await openAlertModal({
        title: $_('Variable'),
        message: `${$_('There is already a variable with this name.')} "${nextName}"`
      })
      setDraftName(v, currentName)
      inputEl && (inputEl.value = currentName)
      inputEl?.focus()
      return
    }

    if (nextName !== currentName) handleRename(v.name, nextName)
    clearDraftName(v)
  }

  const suggestFromFolder = async (): Promise<void> => {
    const document = _activeDocumentEditor?.document
    const isDesktop = Platform.getPlatform() === Platform.SUPPORTED_PLATFORMS.desktop
    const folder = document ? folderOfDocument(document, isDesktop) : ''
    if (folder) return openVariableSuggestions(folder)
    await openAlertModal({
      title: $_('Variable suggestions'),
      message: $_('Save this document in a folder with others first.')
    })
  }

  // ✅ IMPROVEMENT: Use $derived for filtering.
  // This automatically updates when _vars or _search changes without an explicit function call.
  let filteredVars = $derived(
    _vars
      .filter((v) => {
        const type = v?.rawValue?.type ?? getType(v?.value)
        if (type === VariableManipulatorUtils.VAR_TYPE.spreadsheet) return false
        const source = getVarSource(v)
        if (_sourceFilter === 'unused') {
          if (getUsageCount(v)) return false
        } else if (_sourceFilter !== 'all' && source !== _sourceFilter) return false
        if (!_search) return true
        const search = _search.toLowerCase()
        return (
          getDisplayName(v).toLowerCase().includes(search) ||
          getAliases(v).some((alias) => alias?.toLowerCase().includes(search)) ||
          String(v.value).toLowerCase().includes(search)
        )
      })
      .sort((a, b) => {
        const aSource = getVarSource(a) === 'ai' ? 1 : 0
        const bSource = getVarSource(b) === 'ai' ? 1 : 0
        if (aSource !== bSource) return aSource - bSource
        const usageDiff = getUsageCount(b) - getUsageCount(a)
        if (usageDiff !== 0) return usageDiff
        return getDisplayName(a).localeCompare(getDisplayName(b))
      })
  )

  // Track the current watched path to prevent duplicate watchers
  let currentWatchedPath = ''
  let stopWatching: (() => void) | null = null
  let fileChangeListenerRegistered = false
  let unsubscribeVariableChange: (() => void) | null = null

  // Inside your script tag
  // let _newType = $state(VariableManipulatorUtils.VAR_TYPE.text);
  // let _newVariable = $state({
  //     name: '',
  //     value: '',
  //     prompt: '',
  //     url: ''
  // });
  // A safe "Computed" proxy for the UI to bind to
  const uiBinding = {
    get current() {
      if (typeof _newVariable.rawValue === 'object' && _newVariable.rawValue !== null) {
        if (_newType === 'ai') return _newVariable.rawValue.prompt || ''
        if (_newType === 'file' || _newType === 'folder') return _newVariable.rawValue.url || ''
      }
      // Fallback to the string value
      return _newVariable.value || ''
    },
    set current(v) {
      // 1. If we are in AI mode, ensure rawValue is an object and set prompt
      if (_newType === 'ai') {
        if (typeof _newVariable.rawValue !== 'object') _newVariable.rawValue = {}
        _newVariable.rawValue.prompt = v
      }
      // 2. If we are in File/Folder mode, set the URL
      else if (_newType === 'file' || _newType === 'folder') {
        if (typeof _newVariable.rawValue !== 'object') _newVariable.rawValue = {}
        _newVariable.rawValue.url = v
        // _newVariable.url = v // Sync flat field
      }
      // 3. Otherwise, treat it as a standard value
      else {
        _newVariable.value = v
        _newVariable.rawValue = v
      }
    }
  }

  // Replace $: with $effect
  $effect(() => {
    // 1. Capture current values from the proxy and state
    const type = _newType
    const currentVal = uiBinding.current

    // --- CASE A: AUTO-DETECTION (While in 'text' mode) ---
    if (type === VariableManipulatorUtils.VAR_TYPE.text && typeof currentVal === 'string') {
      // 1. AI Intent Detection
      const aiKeywords = ['write a', 'summarize', 'explain', 'translate', 'generate']
      if (aiKeywords.some((k) => currentVal.toLowerCase().startsWith(k))) {
        // _newType = VariableManipulatorUtils.VAR_TYPE.ai
        // The uiBinding.set logic handles the conversion from string to {prompt: ...}
        uiBinding.current = currentVal
        return
      }

      // 2. Path Intent Detection
      if (currentVal.startsWith('/') || currentVal.includes(':\\')) {
        _newType = VariableManipulatorUtils.VAR_TYPE.file
        uiBinding.current = currentVal
        return
      }

      // 3. Formula Intent Detection (Innovation)
      if (currentVal.startsWith('=')) {
        // Keep as text, but perhaps trigger a 'Formula Mode' UI hint
      }
    }

    // --- CASE B: TYPE MIGRATION (When user manually changes the dropdown) ---
    // Note: If uiBinding is implemented correctly, it handles the 'shape'
    // of rawValue. We just ensure data isn't lost during the swap.

    // If switching to AI but prompt is empty while value has content
    if (type === VariableManipulatorUtils.VAR_TYPE.ai && !currentVal && _newVariable.value) {
      uiBinding.current = _newVariable.value
      _newVariable.value = ''
    }
  })

  $effect(async () => {
    const editor = $activeDocumentEditorStore
    if (editor && editor.id !== _activeDocumentEditor?.id) {
      _activeDocumentEditor = editor

      // ✅ SETUP
      await initInspector()
      const onExternalVarChange = () => refreshFromDisk()
      // if (hasYjsVarStore()) {
      window.addEventListener('dynadoc:variables:change', onExternalVarChange)
      // }

      // ✅ CLEANUP: This runs when the effect re-runs (editor changes) or component destroys
      return () => {
        // If your API supports unwatching:
        if (currentWatchedPath) {
          window.api.unwatchFile?.(currentWatchedPath, watchCallerId)
        }
        stopWatching?.()
        stopWatching = null
        unsubscribeVariableChange?.()
        unsubscribeVariableChange = null
        window.removeEventListener('dynadoc:variables:change', onExternalVarChange)
      }
    }
  })

  function _refreshNow(changedVarsName?: string[]) {
    if (!_activeDocumentEditor) return
    // We only update _vars; filteredVars updates automatically via $derived
    _vars = listVariables(changedVarsName, _activeDocumentEditor)
    updateUsageCounts()
  }

  // Debounce to avoid refresh storms (typing/editing can emit many change signals).
  const refresh = debounce(_refreshNow, 80, { leading: false, trailing: true })

  // When vars.json changes externally (watcher / other window), re-sync from disk then refresh UI.
  const refreshFromDisk = debounce(
    async () => {
      if (!_activeDocumentEditor) return
      if (isVariableSyncInProgress(_activeDocumentEditor)) return
      await loadAndDefineVariables(_activeDocumentEditor, true)
      _refreshNow()
    },
    180,
    { leading: false, trailing: true }
  )

  async function watchVarFileChange(): Promise<void> {
    // if (hasYjsVarStore()) return
    if (!window.api?.watchFile || !window.api?.onFileChange) return
    const varStorePath = _activeDocumentEditor?.document.getVarsFilePath()
    if (!varStorePath || varStorePath === currentWatchedPath) return

    currentWatchedPath = varStorePath
    refresh.cancel?.()
    refreshFromDisk.cancel?.()

    // Desktop preload does not provide an unsubscribe; ensure we only register once per inspector.
    if (!fileChangeListenerRegistered) {
      fileChangeListenerRegistered = true
      window.api.onFileChange((_content: string, callerId: string) => {
        if (callerId === watchCallerId) {
          refreshFromDisk()
        }
      })
    }

    stopWatching?.()
    stopWatching = null
    const maybeStop = await window.api.watchFile(varStorePath, watchCallerId)
    stopWatching = typeof maybeStop === 'function' ? maybeStop : null
  }

  async function initInspector() {
    if (!_activeDocumentEditor) return

    await loadAndDefineVariables(_activeDocumentEditor)
    loadStacks()
    _refreshNow()
    void watchVarFileChange()

    // ✅ CRITICAL: Ensure onVariableChange isn't recursively calling refresh
    // if refresh itself triggers a change event.
    // Use a flag or check if the change is external.
    unsubscribeVariableChange?.()
    unsubscribeVariableChange = onVariableChange((_changedName) => {
      if (!isVariableSyncInProgress(_activeDocumentEditor)) {
        refresh()
      }
    })
  }

  function getType(val: any, explicitType?: string): string {
    if (explicitType) return explicitType
    if (val == null) return 'null'
    if (Array.isArray(val)) return 'array'
    if (typeof val === 'object') return 'object'
    if (!isNaN(Number(val))) return 'number'
    if (typeof val === 'string' && val.includes('<p>'))
      return VariableManipulatorUtils.VAR_TYPE.richtext
    return typeof val
  }

  function getNewVariableInput(): string {
    return String(uiBinding.current ?? '').trim()
  }

  function buildVariablePayload(
    type: string,
    input: string,
    existingRawValue?: any,
    format?: string,
    autoUpdate?: boolean
  ) {
    const base = { ...(existingRawValue || {}) }
    const source = base.source || 'user'

    if (type === VariableManipulatorUtils.VAR_TYPE.ai) {
      return { ...base, type, prompt: input, value: input, source }
    }

    if (
      type === VariableManipulatorUtils.VAR_TYPE.file ||
      type === VariableManipulatorUtils.VAR_TYPE.folder
    ) {
      return { ...base, type, url: input, value: input, source }
    }

    if (type === VariableManipulatorUtils.VAR_TYPE.datetime) {
      return { ...base, type, value: input, format: format || base.format, autoUpdate, source }
    }

    if (type === VariableManipulatorUtils.VAR_TYPE.richtext) {
      return { ...base, type, value: input, source }
    }

    return { ...base, type, value: input, format: format || base.format, source }
  }

  function requiresValue(type: string) {
    return ![VariableManipulatorUtils.VAR_TYPE.richtext].includes(type)
  }

  function shouldValidateFormula(text: string) {
    const trimmed = (text || '').trim()
    if (!trimmed) return false
    if (trimmed.startsWith('=')) return true
    if (/\{[^}]+\}/.test(trimmed)) return true
    return false
  }

  async function handleAdd() {
    const name = _newVariable.name.trim()
    const input = getNewVariableInput()
    const format = _newVariable?.rawValue?.format || _newVariableFormat || null
    const autoUpdate = _newVariable?.rawValue?.autoUpdate || _newVariableAutoUpdate || null
    let refreshOption = [name]

    if (!name) {
      await openAlertModal({ title: $_('Variable'), message: $_('Enter a variable name.') })
      return
    }
    const existingVar = _vars.find((v) => getDisplayName(v).toLowerCase() === name.toLowerCase())
    if (existingVar) {
      _nameError = $_('There is already a variable with this name.')
      _search = name
      return
    }

    if (requiresValue(_newType) && !input) {
      await openAlertModal({ title: $_('Variable'), message: $_('Enter a variable value.') })
      return
    }

    if (shouldValidateFormula(input)) {
      const trimmed = input.trim()
      const validationInput = trimmed.startsWith('=')
        ? trimmed
        : /\{[^}]+\}/.test(trimmed)
          ? `=${trimmed}`
          : trimmed
      const result = validateFormulaInput(validationInput, _activeDocumentEditor)
      if (!result.valid) {
        await openAlertModal({
          title: 'Formula',
          message: result.error || 'Invalid formula.'
        })
        return
      }
    }

    _search = '' // Clear search

    const payload = buildVariablePayload(
      _newType,
      input,
      _newVariable?.rawValue,
      format,
      autoUpdate
    )
    const advancedPayload = {
      name,
      aliases: parseListInput(_newAliases),
      description: _newDescription?.trim() || undefined,
      visibility: _newVisibility || undefined
    }

    defineVariable(name, { ...payload, ...advancedPayload }, true, _activeDocumentEditor)

    if (_newType === VariableManipulatorUtils.VAR_TYPE.ai && input) {
      refreshOption = null
      runAI(
        input,
        _activeDocumentEditor,
        () => {
          payload.value = '...'
          refresh()
        },
        (chunk) => {
          payload.value += chunk
          refresh()
        },
        (data) => {
          payload.value = data
          setVariable(name, { ...payload, ...advancedPayload }, _activeDocumentEditor)
          refresh()
        }
      )
    }

    refresh(refreshOption)
    _newVariable = { name: '', value: '', rawValue: {} }
    _nameError = ''
    _newVariableFormat = VariableManipulatorUtils.EXCEL_FORMATS.GENERAL
    _newVariableAutoUpdate = false
    _newType = VariableManipulatorUtils.VAR_TYPE.text
    _newAliases = ''
    _newDescription = ''
    _newVisibility = 'package'
    _showAdvancedNew = false
    const message = `${$_('Variable added successfully:')} ${name}`
    toast.success(message, {
      position: 'bottom-end'
      // style: 'background: #333; color: #fff; font-size: 12px; border: 1px solid #f44336;'
    })
  }

  async function handleUpdate(v: Variable, newValue: string, format?: string) {
    const type = v.rawValue?.type ?? getType(v.value)
    const payload = buildVariablePayload(type, newValue, v.rawValue, format, v.rawValue?.autoUpdate)
    setVariable(v.name, payload, _activeDocumentEditor)
    refresh([getDisplayName(v)])
  }

  async function handleUpdateMeta(v: Variable, patch: Record<string, any>) {
    if (
      'visibility' in patch &&
      !(await confirmLeavingOrganization(v.name, v.rawValue, patch.visibility))
    ) {
      refresh()
      return
    }
    const type = v.rawValue?.type ?? getType(v.value)
    const nextRawValue = {
      ...(v.rawValue || {}),
      ...patch,
      type
    }
    if (patch.value === undefined) {
      nextRawValue.value = nextRawValue.value ?? v.value ?? ''
    }
    setVariable(v.name, nextRawValue, _activeDocumentEditor)
    refresh([getDisplayName(v)])
  }

  function handleRename(oldName: string, newName: string) {
    if (!newName || newName === oldName) return
    renameVariable(oldName, newName, _activeDocumentEditor)
    refresh()
  }

  async function handleDelete(name: string) {
    const existing = _vars.find(
      (v) => v.name === name || getDisplayName(v).toLowerCase() === name.toLowerCase()
    )
    const displayName = existing ? getDisplayName(existing) : name
    const confirmed = await openConfirmModal({
      title: $_('Delete variable'),
      message: `${$_('Delete variable')} "${displayName}"?`,
      confirmText: $_('Delete'),
      destructive: true
    })
    if (!confirmed) return

    deleteVariable(name, _activeDocumentEditor)
    refresh()
  }

  async function handleCopyVariableName(v: Variable) {
    const name = getDisplayName(v) || getVarKey(v)
    if (!name) return
    try {
      await EditorCommonUtils.copyToClipboard(name)
      toast.success($_('Variable name copied.'))
    } catch {
      toast.error($_('Unable to copy variable name.'))
    }
  }

  function handleSelectAllUsages(v: Variable) {
    const editor = _editor
    if (!editor?.view?.dom) {
      toast.error($_('No active editor.'))
      return
    }
    const usageKey = getUsageKey(v)
    if (!usageKey) return
    const selector = `[${CustomVarExtensionProps.tagAttributeDataVariable}="${escapeSelectorValue(usageKey)}"]`
    const nodes = Array.from(editor.view.dom.querySelectorAll(selector)) as HTMLElement[]
    if (!nodes.length) {
      toast.error($_('No usages found in this document.'))
      return
    }

    const first = nodes[0]
    try {
      const pos = editor.view.posAtDOM(first, 0)
      const node = editor.state.doc.nodeAt(pos)
      if (node) {
        const selection = NodeSelection.isSelectable(node)
          ? NodeSelection.create(editor.state.doc, pos)
          : TextSelection.create(editor.state.doc, pos, pos + node.nodeSize)
        editor.view.dispatch(editor.state.tr.setSelection(selection).scrollIntoView())
      }
    } catch {
      // ignore selection errors, still highlight usages
    }

    nodes.forEach((el) => el.classList.add('variable-usage-highlight'))
    window.setTimeout(() => {
      nodes.forEach((el) => el.classList.remove('variable-usage-highlight'))
    }, 1800)
    first.scrollIntoView({ block: 'center' })
  }

  function handleUndo() {
    undoLastDelete(_activeDocumentEditor)
    refresh()
  }

  function handleRedo() {
    redoLastDelete(_activeDocumentEditor)
    refresh()
  }

  async function handlePickFile(v: Variable, isVariableEditing: boolean = false) {
    const result = await window.api.openDialogFile()
    // console.log('dialog:openFile filePaths result', result)

    // const result = await window.api.openDialogDirectory({ properties: ['openFile'] })
    if (result) {
      const payload = buildVariablePayload(
        VariableManipulatorUtils.VAR_TYPE.file,
        result,
        v.rawValue
      )
      v.value = result
      v.rawValue = payload
      if (isVariableEditing) {
        setVariable(v.name, payload, _activeDocumentEditor)
        refresh([getDisplayName(v)])
      }

      /* setVariable(v.name, {
        type: VariableManipulatorUtils.VAR_TYPE.file,
        value: result,
        url: result
      })
      refresh() */
    }
  }

  async function handlePickFolder(v: Variable, isVariableEditing: boolean = false) {
    const result = await window.api.openDialogDirectory()
    if (result) {
      const payload = buildVariablePayload(
        VariableManipulatorUtils.VAR_TYPE.folder,
        result,
        v.rawValue
      )
      v.value = result
      v.rawValue = payload
      if (isVariableEditing) {
        setVariable(v.name, payload, _activeDocumentEditor)
        refresh([getDisplayName(v)])
      }
      /* setVariable(v.name, {
        type: VariableManipulatorUtils.VAR_TYPE.folder,
        value: result,
        url: result
      })
      refresh() */
    }
  }

  function handleEditRichText(v: Variable, isVariableEditing: boolean = false) {
    _editingVar = v
    _showRichEditor = true
    _isRichTextVariableEditing = isVariableEditing
  }

  function handleSaveRichText(newHtml: string) {
    if (_editingVar) {
      const payload = buildVariablePayload(
        VariableManipulatorUtils.VAR_TYPE.richtext,
        newHtml,
        _editingVar.rawValue
      )
      _editingVar.value = newHtml
      _editingVar.rawValue = payload
      if (_isRichTextVariableEditing) {
        setVariable(_editingVar.name, payload, _activeDocumentEditor)
        refresh([getDisplayName(_editingVar)])
      }
      /* setVariable(editingVar.name, {
        type: VariableManipulatorUtils.VAR_TYPE.richtext,
        value: newHtml
      })
      refresh() */
      _showRichEditor = false
      _editingVar = _vars.find((item) => item.name === _editingVar.name)
    }
  }

  async function handleAIUpdate(v: Variable, newValue: string) {
    // async function handleAIInput(name: string, val: any) {

    const prompt = newValue.trim()
    if (!prompt) return

    const payload = buildVariablePayload(VariableManipulatorUtils.VAR_TYPE.ai, prompt, v.rawValue)
    v.rawValue = payload
    v.value = payload.value
    setVariable(v.name, payload, _activeDocumentEditor)
    refresh([getDisplayName(v)])
  }
  async function handleAIInput(v: Variable, isVariableEditing: boolean = false) {
    // async function handleAIInput(name: string, val: any) {

    const prompt = (v.rawValue?.prompt || '').trim()
    if (!prompt) return

    const payload = buildVariablePayload(VariableManipulatorUtils.VAR_TYPE.ai, prompt, v.rawValue)
    v.rawValue = payload
    v.value = payload.value

    if (isVariableEditing) {
      setVariable(v.name, payload, _activeDocumentEditor)
      refresh([getDisplayName(v)])
    }

    runAI(
      prompt,
      _activeDocumentEditor,
      () => {
        // isLoading = true
        payload.value = '...'
        setVariable(v.name, payload, _activeDocumentEditor)
        refresh([getDisplayName(v)])
      },
      (chunk) => {
        // responseText += chunk
        payload.value += chunk
        setVariable(v.name, payload, _activeDocumentEditor)
        refresh([getDisplayName(v)])
      },
      (data) => {
        payload.value = data
        setVariable(v.name, payload, _activeDocumentEditor)
        refresh([getDisplayName(v)])
      }
    )
  }

  const typeOf = (v: Variable): string => v.rawValue?.type ?? getType(v.value)
  const TYPES = VariableManipulatorUtils.VAR_TYPE
  const hasFormat = (type: string): boolean => type === TYPES.text || type === TYPES.datetime
  const typeLabel = (type: string): string => {
    const key = Object.entries(TYPES).find(([, value]) => value === type)?.[0]
    return key ? VariableManipulatorUtils.VAR_LABELS[key] : type
  }
  /** What a formula gives: shown only when it is not what was typed. */
  const resultOf = (v: Variable): string => {
    const shown = String(getVariableDisplayValue(v) ?? '')
    return shown === String(getDraftValue(v) ?? '') ? '' : shown
  }
  const _fields = $derived(
    filteredVars.filter((v) => hasFormat(typeOf(v)) && !isAiVar(v) && !isTableCellVariable(v))
  )
  const _unusedCount = $derived(_vars.filter((v) => !getUsageCount(v)).length)

  /** Puts the variable at the cursor of the document. */
  function insertHere(v: Variable): void {
    const entry = _$_wysiwygEditorsList.getDisplayedEntry()
    const editor = entry?.editor
    if (!editor?.isEditable) {
      toast.error($_('No active editor.'))
      return
    }
    const value = String(getVariableDisplayValue(v) ?? '')
    editor.chain().focus().addVariableAt(getUsageKey(v), value).run()
  }

  function commitValue(v: Variable, value: unknown): void {
    const text = String(value ?? '').trim()
    // Leaving a field without a change is not an edit.
    if (text !== String(v.rawValue?.value ?? v.value ?? '')) {
      void handleUpdate(v, text, v.rawValue?.format)
    }
    clearDraftValue(v)
  }
</script>

<div class="pane" data-pane="variables">
  <PaneHead title={$_('Variables')}>
    <button
      type="button"
      class="pane-icon"
      aria-pressed={_isFilling}
      title={$_('Fill in the values')}
      aria-label={$_('Fill in the values')}
      onclick={() => (_isFilling = !_isFilling)}
    >
      <i class="ph-light ph-textbox"></i>
    </button>
    <button
      type="button"
      class="pane-icon"
      title={$_('Suggest variables from this folder')}
      aria-label={$_('Suggest variables from this folder')}
      onclick={suggestFromFolder}
    >
      <i class="ph-light ph-magic-wand"></i>
    </button>
    <button
      type="button"
      class="pane-icon"
      title={$_('Undo the last deletion')}
      aria-label={$_('Undo the last deletion')}
      onclick={handleUndo}
    >
      <i class="ph-light ph-arrow-u-up-left"></i>
    </button>
    <InfoPopover title={$_('What are variables?')} maxWidth={320}>
      <p>
        {$_(
          'A variable keeps a name, a number or a date in one place. Change it here, and every place that uses it changes.'
        )}
      </p>
      <p>
        {$_(
          'Type @ in the text to insert one, or select a text and choose Variable in the ribbon.'
        )}
      </p>
      <p>
        {$_('A value that starts with = is a formula: {formula}', {
          values: { formula: '={price}*1.2' }
        })}
      </p>
    </InfoPopover>
  </PaneHead>

  <div class="pane-body">
    <div class="pane-section">
      <div class="pane-row">
        <input
          type="search"
          class="pane-field"
          placeholder={$_('Filter variables...')}
          aria-label={$_('Filter variables...')}
          bind:value={_search}
        />
        <select class="pane-field which" aria-label={$_('Which ones')} bind:value={_sourceFilter}>
          <option value="all">{$_('All')}</option>
          <option value="user">{$_('Written')}</option>
          <option value="ai">{$_('By AI')}</option>
          <option value="unused">{$_('Not used')} ({_unusedCount})</option>
        </select>
      </div>
      <div class="language">
        <span>{$_('Document language')}</span>
        <LanguageSelect
          value={_documentLanguage}
          offered={_documentLanguages}
          label={$_('Document language')}
          emptyLabel={$_('Not set (default values)')}
          onSelect={(tag) => setDocumentLanguage(_activeDocumentEditor, tag)}
        />
      </div>
    </div>

    {#if _isFilling}
      <section class="pane-section" aria-label={$_('Fill in the values')}>
        <h3>{$_('Fill in the values')}</h3>
        {#each _fields as v (v.name)}
          <label class="pane-label" for="fill-{v.name}">
            {v.rawValue?.description || getDisplayName(v)}
          </label>
          <input
            id="fill-{v.name}"
            class="pane-field"
            value={getDraftValue(v)}
            oninput={(event) => setDraftValue(v, event.currentTarget.value)}
            onchange={(event) => commitValue(v, event.currentTarget.value)}
          />
        {:else}
          <p class="pane-note">{$_('There is nothing to fill in yet.')}</p>
        {/each}
      </section>
    {:else}
      <section class="pane-section" aria-label={$_('New variable')}>
        <h3>{$_('New variable')}</h3>
        <div class="stack">
          <input
            type="text"
            class="pane-field"
            placeholder={$_('Variable Name (e.g. user_name)')}
            aria-invalid={Boolean(_nameError)}
            bind:value={_newVariable.name}
            oninput={() => (_nameError = '')}
          />
          {#if _nameError}<p class="pane-error" role="alert">{_nameError}</p>{/if}
          <div class="format-row">
            <select class="pane-field" aria-label={$_('Type')} bind:value={_newType}>
              {#each Object.entries(TYPES) as [key, value] (key)}
                <option {value}>{$_(VariableManipulatorUtils.VAR_LABELS[key])}</option>
              {/each}
            </select>
            {#if hasFormat(_newType)}<VariableFormatPicker bind:value={_newVariableFormat} />{/if}
          </div>
          {#if _newType === TYPES.datetime}
            <input
              type="datetime-local"
              class="pane-field"
              aria-label={$_('Value')}
              bind:value={uiBinding.current}
            />
            <label class="pane-check">
              <input type="checkbox" bind:checked={_newVariableAutoUpdate} />
              <span>{$_('Always the current date')}</span>
            </label>
          {:else if _newType === TYPES.file || _newType === TYPES.folder}
            <div class="pane-row">
              <input
                type="text"
                class="pane-field"
                aria-label={$_('Value')}
                placeholder={_newType === TYPES.file ? $_('Path or address') : $_('Folder')}
                bind:value={uiBinding.current}
              />
              <button
                type="button"
                class="pane-icon"
                title={$_('Choose…')}
                aria-label={$_('Choose…')}
                onclick={() =>
                  _newType === TYPES.file
                    ? handlePickFile(_newVariable)
                    : handlePickFolder(_newVariable)}
              >
                <i class="ph-light ph-folder-open"></i>
              </button>
            </div>
          {:else if _newType === TYPES.richtext}
            <button
              type="button"
              class="pane-button is-wide"
              onclick={() => handleEditRichText(_newVariable)}
            >
              <i class="ph-light ph-text-aa"></i>{$_('Compose Rich Text...')}
            </button>
          {:else}
            <VariableCodexInput
              className="pane-field"
              placeholder={_newType === TYPES.ai
                ? $_('What the AI should write')
                : $_('Value, or =formula')}
              value={uiBinding.current}
              documentEditor={_activeDocumentEditor}
              onChange={(nextValue) => (uiBinding.current = nextValue)}
              onEnter={() => handleAdd()}
            />
          {/if}
          {#if _showAdvancedNew}
            <input
              type="text"
              class="pane-field"
              placeholder={$_('Description (optional)')}
              aria-label={$_('Description')}
              bind:value={_newDescription}
            />
            <input
              type="text"
              class="pane-field"
              placeholder={$_('Other names, with commas')}
              aria-label={$_('Aliases')}
              bind:value={_newAliases}
            />
            <select class="pane-field" aria-label={$_('Used in')} bind:value={_newVisibility}>
              <option value="document">{$_('This document')}</option>
              <option value="package">{$_('This document and its files')}</option>
              <option value="desktop">{$_('All documents on this device')}</option>
              <option value="cloud">{$_('All my documents')}</option>
              <option value="organization" disabled={!$organizationWritable}>
                {$_('Organization')}
              </option>
            </select>
          {/if}
          <div class="pane-row">
            <button type="button" class="pane-button is-main" onclick={handleAdd}>
              {$_('Add')}
            </button>
            <button
              type="button"
              class="pane-link"
              onclick={() => (_showAdvancedNew = !_showAdvancedNew)}
            >
              {_showAdvancedNew ? $_('Fewer options') : $_('More options')}
            </button>
          </div>
        </div>
      </section>

      <section class="pane-section" aria-label={$_('In this document')}>
        <h3>{$_('In this document')} <span class="pane-count">{filteredVars.length}</span></h3>
        {#each filteredVars as v (v.name)}
          {@const type = typeOf(v)}
          {@const name = getDisplayName(v)}
          {@const result = resultOf(v)}
          <div class="variable" data-variable-item={name}>
            <div class="variable-head">
              <span class="variable-name" title={v.rawValue?.description || name}>
                {name}
                {#if isAiVar(v) || type === TYPES.ai}<small>{$_('AI')}</small>{/if}
              </span>
              <button
                type="button"
                class="variable-uses"
                disabled={!getUsageCount(v)}
                title={$_('Show where it is used')}
                aria-label={$_('Show where it is used')}
                onclick={() => handleSelectAllUsages(v)}
              >
                ×{getUsageCount(v)}
              </button>
              <button
                type="button"
                class="pane-icon"
                title={$_('Insert at the cursor')}
                aria-label={$_('Insert at the cursor')}
                onmousedown={(event) => event.preventDefault()}
                onclick={() => insertHere(v)}
              >
                <i class="ph-light ph-plus-circle"></i>
              </button>
              <button
                type="button"
                class="pane-icon"
                aria-expanded={_expandedAdvancedVarId === v.name}
                title={$_('Advanced settings')}
                aria-label={$_('Advanced settings')}
                onclick={() =>
                  (_expandedAdvancedVarId = _expandedAdvancedVarId === v.name ? null : v.name)}
              >
                <i class="ph-light ph-sliders-horizontal"></i>
              </button>
            </div>

            {#if type === TYPES.file || type === TYPES.folder}
              <button
                type="button"
                class="pane-button is-wide"
                onclick={() =>
                  type === TYPES.file ? handlePickFile(v, true) : handlePickFolder(v, true)}
              >
                <i class="ph-light ph-folder-open"></i>
                <span class="cut">{v.rawValue?.url || $_('Choose…')}</span>
              </button>
            {:else if type === TYPES.richtext}
              <button
                type="button"
                class="pane-button is-wide"
                onclick={() => handleEditRichText(v, true)}
              >
                <i class="ph-light ph-text-aa"></i>{$_('Edit Text')}
              </button>
            {:else if type === TYPES.ai}
              <textarea
                class="pane-field"
                rows="2"
                aria-label={$_('What the AI should write')}
                value={v.rawValue?.prompt}
                onchange={(event) => handleAIUpdate(v, event.currentTarget.value)}></textarea>
              <button
                type="button"
                class="pane-button"
                style="margin-top: 6px"
                onclick={() => handleAIInput(v, true)}
              >
                <i class="ph-light ph-sparkle"></i>{$_('Write it again')}
              </button>
            {:else}
              <VariableCodexInput
                className="pane-field"
                value={getDraftValue(v)}
                documentEditor={_activeDocumentEditor}
                contextNodeId={v.rawValue?.nodeId}
                onChange={(nextValue) => setDraftValue(v, nextValue)}
                onBlur={(nextValue) => commitValue(v, nextValue)}
                onEnter={() => commitValue(v, getDraftValue(v))}
              />
            {/if}
            {#if result && type !== TYPES.file && type !== TYPES.folder}
              <p class="variable-result" title={result}>{result}</p>
            {/if}

            {#if _expandedAdvancedVarId === v.name}
              <div class="settings">
                {#if isTranslatableType(v.rawValue?.type)}
                  <VariableTranslationsEditor
                    translations={v.rawValue?.translations}
                    defaultValue={String(v.rawValue?.value ?? '')}
                    isRichText={type === TYPES.richtext}
                    offered={_documentLanguages}
                    onChange={(translations) => handleUpdateMeta(v, { translations })}
                  />
                {/if}
                <label class="pane-label" for="name-{v.name}">{$_('Name')}</label>
                <input
                  id="name-{v.name}"
                  class="pane-field"
                  value={getDraftName(v)}
                  readonly={isTableCellVariable(v)}
                  title={isTableCellVariable(v)
                    ? $_('Table cell variable name is managed automatically.')
                    : ''}
                  oninput={(event) => setDraftName(v, event.currentTarget.value)}
                  onchange={(event) =>
                    commitRename(v, event.currentTarget.value, event.currentTarget)}
                />
                {#if hasFormat(type)}
                  <label class="pane-label" for="format-{v.name}">
                    {$_('Format')} · {$_(typeLabel(type))}
                  </label>
                  <select
                    id="format-{v.name}"
                    class="pane-field"
                    value={v.rawValue?.format ?? VariableManipulatorUtils.EXCEL_FORMATS.GENERAL}
                    onchange={(event) => handleUpdateMeta(v, { format: event.currentTarget.value })}
                  >
                    {#each Object.entries(VariableManipulatorUtils.FORMAT_LABELS) as [key, label] (key)}
                      <option value={VariableManipulatorUtils.EXCEL_FORMATS[key]}>{label}</option>
                    {/each}
                  </select>
                {/if}
                {#if type === TYPES.datetime}
                  <label class="pane-check">
                    <input
                      type="checkbox"
                      checked={Boolean(v.rawValue?.autoUpdate)}
                      onchange={(event) =>
                        handleUpdateMeta(v, { autoUpdate: event.currentTarget.checked })}
                    />
                    <span>{$_('Always the current date')}</span>
                  </label>
                {/if}
                <label class="pane-label" for="about-{v.name}">{$_('Description')}</label>
                <input
                  id="about-{v.name}"
                  class="pane-field"
                  value={v.rawValue?.description || ''}
                  onchange={(event) =>
                    handleUpdateMeta(v, { description: event.currentTarget.value })}
                />
                <label class="pane-label" for="alias-{v.name}">
                  {$_('Other names, with commas')}
                </label>
                <input
                  id="alias-{v.name}"
                  class="pane-field"
                  value={listToInput(v.rawValue?.aliases)}
                  onchange={(event) =>
                    handleUpdateMeta(v, { aliases: parseListInput(event.currentTarget.value) })}
                />
                <label class="pane-label" for="scope-{v.name}">{$_('Used in')}</label>
                <select
                  id="scope-{v.name}"
                  class="pane-field"
                  value={v.rawValue?.visibility || 'package'}
                  onchange={(event) =>
                    handleUpdateMeta(v, { visibility: event.currentTarget.value })}
                >
                  <option value="document">{$_('This document')}</option>
                  <option value="package">{$_('This document and its files')}</option>
                  <option value="desktop">{$_('All documents on this device')}</option>
                  <option value="cloud">{$_('All my documents')}</option>
                  <option
                    value="organization"
                    disabled={!$organizationWritable && v.rawValue?.visibility !== 'organization'}
                  >
                    {$_('Organization')}
                  </option>
                </select>
                <div class="pane-row" style="margin-top: 10px">
                  <button
                    type="button"
                    class="pane-button"
                    onclick={() => handleCopyVariableName(v)}
                    title={$_('Copy variable name')}
                  >
                    <i class="ph-light ph-copy"></i>{$_('Copy the name')}
                  </button>
                  <button type="button" class="pane-button" onclick={() => handleDelete(v.name)}>
                    <i class="ph-light ph-trash"></i>{$_('Delete')}
                  </button>
                </div>
              </div>
            {/if}
          </div>
        {:else}
          <p class="pane-note">
            {_search || _sourceFilter !== 'all'
              ? $_('No variable matches.')
              : $_('There are no variables yet. Add one above, or let dynadoc suggest some.')}
          </p>
        {/each}
      </section>
    {/if}
  </div>
</div>
{#if _showRichEditor}
  <TiptapModalEditor
    initialContent={_editingVar?.rawValue?.value || _editingVar?.value}
    open={_showRichEditor}
    onSave={(html) => handleSaveRichText(html)}
    onCancel={() => (_showRichEditor = false)}
  />
{/if}

<style>
  :global(.variable-usage-highlight) {
    outline: 1px solid color-mix(in srgb, var(--accent) 90%, transparent);
    background: color-mix(in srgb, var(--accent) 20%, transparent);
    border-radius: 2px;
  }

  .stack {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  /* The type and its format, one above the other: both have names to read. */
  .format-row {
    display: grid;
    gap: 6px;
  }
  .format-row :global(.format-trigger) {
    box-sizing: border-box;
    width: 100%;
    min-height: 32px;
    padding: 4px 10px;
    border-radius: 7px;
  }
  .format-row :global(.format-trigger > div:first-child) {
    flex-direction: row;
    align-items: center;
    gap: 8px;
  }
  .format-row :global(.format-trigger .eyebrow) {
    color: var(--inert);
    font-size: 12px;
    font-weight: 400;
    letter-spacing: 0;
    text-transform: none;
  }
  .format-row :global(.format-trigger .current-value) {
    font-size: 12.5px;
    font-weight: 500;
  }
  .pane :global(.codex-input) {
    border-color: var(--fieldline);
    border-radius: 7px;
    font-size: 12.5px;
  }
  .language :global(select) {
    height: 32px;
    padding: 0 8px;
    border-radius: 7px;
    font-size: 12.5px;
  }
  .which {
    flex: 0 1 92px !important;
  }
  .language {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 10px;
    color: var(--inert);
    font-size: 12px;
  }
  .variable {
    padding: 6px 0 10px;
    border-top: 1px solid var(--line);
  }
  .variable:first-of-type {
    border-top: 0;
  }
  .variable-head {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .variable-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .variable-name small {
    color: var(--accent-text);
    font-weight: 400;
  }
  .variable-uses {
    padding: 2px 6px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--accent-text);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }
  .variable-uses:hover:not(:disabled) {
    background: var(--hover);
  }
  .variable-uses:disabled {
    color: var(--inert);
    cursor: default;
  }
  .variable-result {
    margin: 4px 2px 0;
    overflow: hidden;
    color: var(--inert);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .settings {
    margin-top: 8px;
    padding: 8px 10px 10px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--hover) 55%, transparent);
  }
  .cut {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
