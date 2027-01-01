<!--
 Copyright (C) 2025 Dashmake Inc.

 This file is part of DDoc Office.

 DDoc Office is free software: you can redistribute it and/or modify
 it under the terms of the GNU General Public License as published by
 the Free Software Foundation, either version 3 of the License, or
 (at your option) any later version.

 DDoc Office is distributed in the hope that it will be useful,
 but WITHOUT ANY WARRANTY; without even the implied warranty of
 MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 GNU General Public License for more details.

 You should have received a copy of the GNU General Public License
 along with DDoc Office.  If not, see <https://www.gnu.org/licenses/>.
-->

<script lang="ts">
  import { _ } from 'svelte-i18n'
  import { onMount } from 'svelte'
  import toast from 'svelte-hot-french-toast'
  import { get } from 'svelte/store'
  import type { editor as MonacoEditor, IDisposable } from 'monaco-editor'
  import type { Editor } from '@tiptap/core'
  import type { Transaction } from 'prosemirror-state'
  import { loadMonaco, MONACO_FONT, type Monaco } from '../../../../libs/monaco'
  import { DocumentCode, type CodeEdit } from '../../../../services/code/documentCode'
  import {
    loadCodeLanguage,
    type CodeLanguage,
    type CodeLanguageId,
    type CodeProblem
  } from '../../../../services/code/languages/types'
  import { onBeforeSave } from '../../../../services/code/pendingCode'
  import { _$_wysiwygEditorsList } from '../../../../stores/editor.store'
  import { openConfirmModal } from '../../../../stores/confirmModal.store'
  import {
    _$_codeLanguage,
    _$_codeMinimapVisible,
    _$_codeWordWrap,
    _$_documentCodeEditorVisible
  } from '../../../../stores/common.store'
  import { listVariables } from '../../../../extensions/tiptap/CustomVarExtension/stores/variableManipulator'
  import { buildVarDropdownItems } from '../../../../extensions/tiptap/CustomVarExtension/utils/variableDropdown.utils'
  import { renderVariable } from '../../../../extensions/tiptap/CustomVarExtension/utils/variableMarkup.utils'
  import { DOMSerializer } from 'prosemirror-model'

  let { __wysiwygEditorId } = $props<{ __wysiwygEditorId: string }>()

  // Long enough to finish a word, short enough to look immediate.
  const APPLY_AFTER_MS = 180
  const FOLLOW_AFTER_MS = 120

  let host: HTMLDivElement
  let monaco: Monaco | null = null
  let pane = $state.raw<MonacoEditor.IStandaloneCodeEditor | null>(null)
  let code: DocumentCode | null = null
  let editor: Editor | null = null
  let lineMark: MonacoEditor.IEditorDecorationsCollection | null = null
  let applyTimer: ReturnType<typeof setTimeout> | undefined
  let followTimer: ReturnType<typeof setTimeout> | undefined
  let applying = false
  let following = false

  let live = $state(true)
  let waiting = $state(false)
  /** The last change was sent, and the document did not take it. */
  let refused = $state(false)
  let readOnly = $state(false)
  /** The document keeps a trace of what is typed in the page, not of the code. */
  let suggesting = $state(false)
  let problem = $state.raw<CodeProblem | null>(null)
  /** The language now shown. The one wanted is in the store: it may still be loading. */
  let language = $state<CodeLanguageId>('html')
  let failed = $state('')
  let place = $state({ line: 1, column: 1, selected: 0 })
  let lineCount = $state(0)

  let status = $derived.by(() => {
    if (failed) return { kind: 'error', text: failed }
    if (readOnly) return { kind: 'quiet', text: $_('Read only') }
    if (problem) return { kind: 'warning', text: explain(problem) }
    if (refused && waiting) {
      return { kind: 'warning', text: $_('The document did not take this change') }
    }
    if (waiting && !live) return { kind: 'warning', text: $_('Not applied yet') }
    if (suggesting) {
      return { kind: 'warning', text: $_('Changes made in the code are not tracked') }
    }
    return { kind: 'ok', text: live ? $_('In step with the document') : $_('Live update is off') }
  })

  const LANGUAGES: [CodeLanguageId, string][] = [
    ['html', 'HTML'],
    ['markdown', 'Markdown'],
    ['pug', 'Pug']
  ]

  function explain({ kind, tag }: CodeProblem): string {
    if (kind === 'script') return $_('Only the page itself can be written here, not a program')
    if (kind === 'indent') return $_('This line does not line up with the one above')
    if (kind === 'line') return $_('This line is not finished')
    if (!tag) return $_('This part is not finished')
    const values = { tag: kind === 'unopened' ? `</${tag}>` : `<${tag}>` }
    if (kind === 'unclosed') return $_('{tag} is not closed', { values })
    if (kind === 'unopened') return $_('{tag} was never opened', { values })
    if (kind === 'comment') return $_('The comment is not closed')
    return $_('A tag is not finished')
  }

  const currentEditor = (): Editor | null => {
    const found = get(_$_wysiwygEditorsList.get(__wysiwygEditorId)) as Editor | undefined
    return found && !found.isDestroyed ? found : null
  }

  // ── Code → document ───────────────────────────────────────────────────────

  function applyCode(): void {
    clearTimeout(applyTimer)
    if (!waiting || !pane || !code || !editor || editor.isDestroyed || readOnly) return
    // The document may have changed since: it is read first.
    if (followTimer) followDocument()
    const text = pane.getValue()
    try {
      const result = code.apply(text, editor.state)
      if (result.state === 'problem') return showProblem(result.problem)
      showProblem(null)
      failed = ''
      waiting = false
      if (result.state === 'changed') {
        const before = editor.state.doc
        applying = true
        try {
          editor.view.dispatch(result.transaction)
        } finally {
          applying = false
        }
        // Over a limit of the document, for one.
        refused = editor.state.doc === before
        if (refused) {
          code.refused()
          waiting = true
          return
        }
        edit(code.settle(editor.state.doc, text))
      }
    } catch (error) {
      console.error('The code could not be applied', error)
      failed = $_('This code cannot be placed here')
    }
  }

  function showProblem(next: CodeProblem | null): void {
    problem = next
    const model = pane?.getModel()
    if (!model || !monaco) return
    const markers: MonacoEditor.IMarkerData[] = []
    if (next) {
      const start = model.getPositionAt(next.offset)
      const end = model.getPositionAt(next.offset + next.length)
      markers.push({
        severity: monaco.MarkerSeverity.Warning,
        message: explain(next),
        startLineNumber: start.lineNumber,
        startColumn: start.column,
        endLineNumber: end.lineNumber,
        endColumn: end.column
      })
    }
    monaco.editor.setModelMarkers(model, 'dynadoc', markers)
  }

  function goToProblem(): void {
    const model = pane?.getModel()
    if (!problem || !pane || !model) return
    const position = model.getPositionAt(problem.offset)
    pane.setPosition(position)
    pane.revealPositionInCenter(position)
    pane.focus()
  }

  // ── Document → code ───────────────────────────────────────────────────────

  function edit(change: CodeEdit | null): void {
    const model = pane?.getModel()
    if (!change || !model || !pane || !monaco) return
    const { from, to } = change
    let { text } = change
    const count = model.getLineCount()
    let range = new monaco.Range(from + 1, 1, to + 1, 1)
    if (to >= count) {
      // The last line has no line end after it: the one before goes instead.
      text = text.replace(/\n$/, '')
      const lastColumn = model.getLineMaxColumn(count)
      if (from >= count) {
        range = new monaco.Range(count, lastColumn, count, lastColumn)
        if (model.getValueLength()) text = '\n' + text
      } else if (!text && from > 0) {
        range = new monaco.Range(from, model.getLineMaxColumn(from), count, lastColumn)
      } else range = new monaco.Range(from + 1, 1, count, lastColumn)
    }
    following = true
    pane.updateOptions({ readOnly: false })
    try {
      pane.executeEdits('document', [{ range, text }])
    } finally {
      pane.updateOptions({ readOnly })
      following = false
    }
  }

  function followDocument(): void {
    clearTimeout(followTimer)
    followTimer = undefined
    if (!pane || !code || !editor || editor.isDestroyed) return
    edit(code.follow(editor.state.doc, pane.getValue()))
    markLine()
  }

  /** Writes the code of the document again, as it is now. */
  function tidy(): void {
    if (!pane || !code || !editor || editor.isDestroyed) return
    applyCode()
    if (problem) return goToProblem()
    // What was typed is not in the document: writing it again would lose it.
    if (refused && waiting) return
    const text = code.read(editor.state.doc)
    if (text === pane.getValue()) return
    const position = pane.getPosition()
    following = true
    pane.updateOptions({ readOnly: false })
    pane.pushUndoStop()
    pane.executeEdits('document', [{ range: pane.getModel()!.getFullModelRange(), text }])
    pane.pushUndoStop()
    pane.updateOptions({ readOnly })
    following = false
    if (position) pane.setPosition(position)
  }

  // ── Another language ──────────────────────────────────────────────────────

  let choosing = 0
  let current: CodeLanguage | null = null
  /** What each language already printed: going back to one is immediate. */
  let printed = new Map<string, DocumentCode>()

  /**
   * The document is what is kept, and the code is written from it again. So
   * what was typed has to be in the document first.
   */
  async function useLanguage(next: CodeLanguageId): Promise<void> {
    const turn = ++choosing
    if (next === language) return
    let loaded: CodeLanguage | null
    try {
      loaded = await loadCodeLanguage(next)
    } catch (error) {
      console.error('The language did not load', error)
      toast.error($_('The code editor could not be loaded'))
      return
    }
    if (turn !== choosing || !pane || !editor || editor.isDestroyed) return
    applyCode()
    if (waiting && !readOnly) {
      const leave = await openConfirmModal({
        title: $_('The last change is not finished'),
        message: $_(
          'It is not in the document yet, and will be lost if you change the language now.'
        ),
        confirmText: $_('Change anyway'),
        cancelText: $_('Keep editing'),
        destructive: true
      })
      if (!leave) return goToProblem()
      if (turn !== choosing || !pane || !editor || editor.isDestroyed) return
    }
    const place = code?.blockAt((pane.getPosition()?.lineNumber || 1) - 1) ?? null
    const hadFocus = pane.hasTextFocus()
    language = next
    _$_codeLanguage.set(next)
    write(loaded)
    if (place !== null && code) {
      const line = code.lineAt(place + 1) + 1
      pane.setPosition({ lineNumber: line, column: 1 })
      pane.revealLineInCenter(line)
    }
    if (hadFocus) pane.focus()
  }

  /** The code of the document as it is now, in the language given. */
  function write(loaded: CodeLanguage | null): void {
    const model = pane?.getModel()
    if (!pane || !model || !editor || !monaco) return
    clearTimeout(applyTimer)
    clearTimeout(followTimer)
    followTimer = undefined
    current = loaded
    const name = loaded?.id || 'html'
    code = printed.get(name) || new DocumentCode(editor.schema, loaded)
    printed.set(name, code)
    monaco.editor.setModelLanguage(model, loaded?.id || 'html')
    following = true
    pane.setValue(code.read(editor.state.doc))
    following = false
    waiting = false
    failed = ''
    showProblem(null)
    markLine()
  }

  // ── The same place on both sides ──────────────────────────────────────────

  function markLine(): void {
    if (!pane || !code || !editor || !monaco || editor.isDestroyed) return
    const line = code.lineAt(editor.state.selection.from) + 1
    lineMark?.set([
      {
        range: new monaco.Range(line, 1, line, 1),
        options: {
          isWholeLine: true,
          className: 'document-line',
          linesDecorationsClassName: 'document-line-edge'
        }
      }
    ])
    if (!pane.hasTextFocus()) pane.revealLineInCenterIfOutsideViewport(line)
  }

  function showInDocument(line: number): void {
    if (!code || !editor || editor.isDestroyed || waiting) return
    const pos = code.blockAt(line - 1)
    if (pos === null) return
    const element = editor.view.nodeDOM(pos)
    if (!(element instanceof HTMLElement)) return
    const box = element.getBoundingClientRect()
    const frame = (element.closest('.scrollable-section') || document.body).getBoundingClientRect()
    const isSeen = box.bottom > frame.top + 40 && box.top < frame.bottom - 40
    if (!isSeen) element.scrollIntoView({ block: 'center' })
    requestAnimationFrame(() => flash(element))
  }

  function flash(element: HTMLElement): void {
    const { left, top, width, height } = element.getBoundingClientRect()
    if (!width || !height) return
    const mark = document.createElement('div')
    mark.className = 'document-code-flash'
    Object.assign(mark.style, {
      left: `${left - 4}px`,
      top: `${top - 2}px`,
      width: `${width + 8}px`,
      height: `${height + 4}px`
    })
    document.body.appendChild(mark)
    setTimeout(() => mark.remove(), 900)
  }

  // ── Suggestions ───────────────────────────────────────────────────────────

  const printVariable = (name: string): string => {
    const { dom } = DOMSerializer.renderSpec(document, renderVariable({ name }, {}))
    return code?.inline(dom as Element) ?? ''
  }

  /** Blocks of dynadoc that are hard to write by heart. */
  function blockSnippets(): { label: string; text: string }[] {
    if (!editor || !code) return []
    const names = {
      table: $_('Table'),
      taskList: $_('Task list'),
      bulletList: $_('Bullet list'),
      orderedList: $_('Numbered list'),
      blockquote: $_('Quote'),
      codeBlock: $_('Code block'),
      horizontalRule: $_('Horizontal line'),
      pageBreak: $_('Page break')
    }
    const { nodes } = editor.schema
    const result: { label: string; text: string }[] = []
    for (const [name, label] of Object.entries(names)) {
      try {
        let node = nodes[name]?.createAndFill()
        if (name === 'table' && nodes.tableRow && nodes.tableCell) {
          const row = (): any =>
            nodes.tableRow.create(null, [
              nodes.tableCell.createAndFill()!,
              nodes.tableCell.createAndFill()!
            ])
          node = nodes.table.create(null, [row(), row()])
        }
        if (node) result.push({ label, text: code.codeOf(node) })
      } catch {
        // This document has no such block.
      }
    }
    return result
  }

  function suggest(monaco: Monaco, model: MonacoEditor.ITextModel): IDisposable {
    return monaco.languages.registerCompletionItemProvider(['html', 'markdown', 'pug'], {
      triggerCharacters: ['{', '@'],
      provideCompletionItems: (asked, position) => {
        if (asked !== model) return { suggestions: [] }
        const word = asked.getWordUntilPosition(position)
        const before = asked.getLineContent(position.lineNumber).slice(0, word.startColumn - 1)
        // Inside a tag only its attributes make sense.
        if (before.lastIndexOf('<') > before.lastIndexOf('>')) return { suggestions: [] }
        if (language === 'pug' && before.lastIndexOf('(') > before.lastIndexOf(')')) {
          return { suggestions: [] }
        }
        const mark = /[{@]$/.exec(before) ? 1 : 0
        const range = new monaco.Range(
          position.lineNumber,
          word.startColumn - mark,
          position.lineNumber,
          word.endColumn
        )
        const typed = mark ? before.slice(-1) : ''
        const variables = buildVarDropdownItems(listVariables([], __wysiwygEditorId), '').map(
          (item) => ({
            label: { label: item.name, description: $_('Variable') },
            kind: monaco.languages.CompletionItemKind.Variable,
            detail: String(item.value ?? ''),
            filterText: typed + item.name,
            insertText: printVariable(item.name),
            range
          })
        )
        if (mark) return { suggestions: variables }
        const blocks = blockSnippets().map(({ label, text }) => ({
          label: { label, description: 'dynadoc' },
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertText: text,
          range
        }))
        return { suggestions: [...variables, ...blocks] }
      }
    })
  }

  // ── Life ──────────────────────────────────────────────────────────────────

  onMount(() => {
    let gone = false
    const ends: (() => void)[] = []
    let startLanguage: CodeLanguage | null = null

    const readMode = (): void => {
      suggesting = !!(editor?.storage as { review?: { enabled?: boolean } } | undefined)?.review
        ?.enabled
    }
    const onTransaction = ({ transaction }: { transaction: Transaction }): void => {
      readMode()
      if (applying || !transaction.docChanged) return
      clearTimeout(followTimer)
      followTimer = setTimeout(followDocument, FOLLOW_AFTER_MS)
    }
    let markFrame = 0
    const onSelection = (): void => {
      if (followTimer) return
      cancelAnimationFrame(markFrame)
      markFrame = requestAnimationFrame(markLine)
    }

    const bind = (next: Editor | null): void => {
      if (next === editor || !pane) return
      unbind()
      editor = next
      printed = new Map()
      if (!editor) return
      readOnly = !editor.isEditable
      pane.updateOptions({ readOnly })
      readMode()
      write(code ? current : startLanguage)
      editor.on('transaction', onTransaction)
      editor.on('selectionUpdate', onSelection)
    }
    const unbind = (): void => {
      editor?.off('transaction', onTransaction)
      editor?.off('selectionUpdate', onSelection)
      editor = null
    }

    const wanted = get(_$_codeLanguage)
    void Promise.all([loadMonaco(), loadCodeLanguage(wanted)])
      .then(([loaded, known]) => {
        if (gone) return
        monaco = loaded
        startLanguage = known
        language = known?.id || 'html'
        const created = monaco.editor.create(host, {
          language,
          automaticLayout: true,
          fontFamily: MONACO_FONT,
          fontSize: 12.5,
          tabSize: 2,
          wordWrap: get(_$_codeWordWrap) ? 'on' : 'off',
          wrappingIndent: 'indent',
          minimap: { enabled: get(_$_codeMinimapVisible) },
          scrollBeyondLastLine: false,
          smoothScrolling: true,
          bracketPairColorization: { enabled: true },
          linkedEditing: true,
          autoClosingBrackets: 'always',
          scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
          stickyScroll: { enabled: true },
          fixedOverflowWidgets: true,
          ariaLabel: $_('Code of the document'),
          padding: { top: 8, bottom: 8 }
        })
        pane = created
        lineMark = created.createDecorationsCollection()
        const model = created.getModel() as MonacoEditor.ITextModel
        ends.push(() => suggestions.dispose())
        const suggestions = suggest(monaco, model)
        lineCount = model.getLineCount()

        created.onDidChangeModelContent(() => {
          lineCount = model.getLineCount()
          if (following) return
          waiting = true
          clearTimeout(applyTimer)
          if (live) applyTimer = setTimeout(applyCode, APPLY_AFTER_MS)
        })
        created.onDidChangeCursorSelection(({ selection, source }) => {
          place = {
            line: selection.positionLineNumber,
            column: selection.positionColumn,
            selected: model.getValueLengthInRange(selection)
          }
          if (source === 'mouse' && selection.isEmpty()) showInDocument(place.line)
        })
        created.onDidBlurEditorText(() => live && applyCode())
        created.addAction({
          id: 'dynadoc.apply',
          label: $_('Apply to the document'),
          keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
          run: () => applyCode()
        })
        created.addAction({
          id: 'dynadoc.show',
          label: $_('Show in the document'),
          contextMenuGroupId: 'navigation',
          run: (target) => showInDocument(target.getPosition()?.lineNumber || 1)
        })

        // The document may open after this pane, or be opened again.
        ends.push(
          _$_wysiwygEditorsList.get(__wysiwygEditorId).subscribe(() => bind(currentEditor()))
        )
      })
      .catch((error) => {
        console.error('The code editor did not load', error)
        failed = $_('The code editor could not be loaded')
      })

    ends.push(onBeforeSave(() => live && applyCode()))
    return () => {
      if (live) applyCode()
      gone = true
      clearTimeout(applyTimer)
      clearTimeout(followTimer)
      cancelAnimationFrame(markFrame)
      unbind()
      ends.forEach((end) => end())
      const model = pane?.getModel()
      pane?.dispose()
      model?.dispose()
    }
  })

  $effect(() => pane?.updateOptions({ wordWrap: $_$_codeWordWrap ? 'on' : 'off' }))
  $effect(() => pane?.updateOptions({ minimap: { enabled: !!$_$_codeMinimapVisible } }))

  const find = (): void => {
    pane?.focus()
    pane?.trigger('toolbar', 'actions.find', null)
  }
</script>

<section class="document-code" aria-label={$_('Code of the document')}>
  <header>
    <i class="ph-light ph-code" aria-hidden="true"></i>
    <div class="languages" role="radiogroup" aria-label={$_('Language of the code')}>
      {#each LANGUAGES as [id, name] (id)}
        <button
          type="button"
          role="radio"
          aria-checked={language === id}
          onclick={() => useLanguage(id)}
        >
          {name}
        </button>
      {/each}
    </div>
    <button
      type="button"
      role="switch"
      class="live"
      aria-checked={live}
      aria-label={$_('Live')}
      title={$_('The document follows the code as you type')}
      onclick={() => {
        live = !live
        if (live) applyCode()
      }}
    >
      <span class="bulb" class:on={live}></span>
      <span class="name">{$_('Live')}</span>
    </button>
    {#if waiting && !live}
      <button type="button" class="apply" onclick={applyCode}>{$_('Apply')}</button>
    {/if}
    <span class="space"></span>
    <button type="button" class="tool" title={$_('Find')} aria-label={$_('Find')} onclick={find}>
      <i class="ph-light ph-magnifying-glass" aria-hidden="true"></i>
    </button>
    <button
      type="button"
      class="tool"
      title={$_('Tidy the code')}
      aria-label={$_('Tidy the code')}
      onclick={tidy}
    >
      <i class="ph-light ph-magic-wand" aria-hidden="true"></i>
    </button>
    <button
      type="button"
      class="tool view"
      class:on={$_$_codeWordWrap}
      aria-pressed={!!$_$_codeWordWrap}
      title={$_('Wrap long lines')}
      aria-label={$_('Wrap long lines')}
      onclick={() => _$_codeWordWrap.update((value) => !value)}
    >
      <i class="ph-light ph-arrow-u-down-left" aria-hidden="true"></i>
    </button>
    <button
      type="button"
      class="tool view"
      class:on={$_$_codeMinimapVisible}
      aria-pressed={!!$_$_codeMinimapVisible}
      title={$_('Overview')}
      aria-label={$_('Overview')}
      onclick={() => _$_codeMinimapVisible.update((value) => !value)}
    >
      <i class="ph-light ph-sidebar-simple" aria-hidden="true"></i>
    </button>
    <button
      type="button"
      class="tool"
      title={$_('Close')}
      aria-label={$_('Close')}
      onclick={() => _$_documentCodeEditorVisible.set(false)}
    >
      <i class="ph-light ph-x" aria-hidden="true"></i>
    </button>
  </header>
  <div class="code" bind:this={host}></div>
  <footer>
    <button
      type="button"
      class="sync-state {status.kind}"
      title={status.text}
      disabled={!problem}
      onclick={goToProblem}
      aria-live="polite"
    >
      <i
        class="ph-bold {status.kind === 'ok'
          ? 'ph-check'
          : status.kind === 'quiet'
            ? 'ph-lock-simple'
            : 'ph-warning'}"
        aria-hidden="true"
      ></i>
      <span>{status.text}</span>
    </button>
    <span class="space"></span>
    <span class="place" class:aside={status.kind === 'warning' || status.kind === 'error'}>
      {$_('Line {line}, column {column}', { values: { line: place.line, column: place.column } })}
      {#if place.selected}
        · {$_('{count} selected', { values: { count: place.selected } })}
      {:else}
        · {$_('{count} lines', { values: { count: lineCount } })}
      {/if}
    </span>
  </footer>
</section>

<style>
  .document-code {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--panel);
    color: var(--text);
    font-size: 12px;
  }
  header,
  footer {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: none;
    min-width: 0;
    padding: 0 8px;
    background: var(--chrome, var(--panel));
    white-space: nowrap;
  }
  header {
    height: 34px;
    border-bottom: 1px solid var(--line);
  }
  footer {
    height: 26px;
    border-top: 1px solid var(--line);
    color: var(--muted);
    font-size: 11px;
  }
  .languages {
    display: flex;
    flex: none;
    margin-right: 6px;
    padding: 2px;
    border: 1px solid var(--line);
    border-radius: 7px;
  }
  .languages button {
    height: 20px;
    padding: 0 8px;
    border-radius: 5px;
    color: var(--muted);
    font-size: 11.5px;
  }
  .languages button:hover {
    color: var(--text);
  }
  .languages button[aria-checked='true'] {
    background: var(--accent-soft);
    color: var(--accent-text);
    font-weight: 600;
  }
  .space {
    flex: 1;
  }
  .code {
    flex: 1;
    min-height: 0;
  }
  .tool {
    display: grid;
    place-items: center;
    flex: none;
    width: 26px;
    height: 26px;
    border-radius: 5px;
    color: var(--muted);
    font-size: 15px;
  }
  .tool:hover,
  .tool.on {
    background: var(--hover);
    color: var(--accent-text);
  }
  .live {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 22px;
    padding: 0 8px;
    border: 1px solid var(--line);
    border-radius: 11px;
  }
  .live:hover {
    background: var(--hover);
  }
  /* A narrow pane keeps what matters: the language, search and close. */
  @container (max-width: 430px) {
    header > i,
    .live .name {
      display: none;
    }
    .live {
      padding: 0 7px;
    }
    .languages {
      margin-right: 2px;
    }
    /* A warning needs the whole line. */
    .place.aside {
      display: none;
    }
  }
  @container (max-width: 350px) {
    .tool.view {
      display: none;
    }
    .languages button {
      padding: 0 6px;
    }
  }
  .bulb {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--muted);
  }
  .bulb.on {
    background: var(--accent);
  }
  .apply {
    height: 22px;
    padding: 0 10px;
    border-radius: 5px;
    background: var(--accent);
    color: var(--accent-on);
    font-weight: 600;
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  .sync-state {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    overflow: hidden;
  }
  .sync-state span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sync-state.ok i {
    color: var(--accent-text);
  }
  .sync-state.warning {
    color: #b45309;
  }
  :global(.dark) .sync-state.warning {
    color: #ffd166;
  }
  .sync-state.warning:not(:disabled):hover {
    text-decoration: underline;
  }
  .sync-state.error {
    color: #d9364f;
  }
  .document-code :global(.document-line) {
    background: var(--accent-soft);
  }
  .document-code :global(.document-line-edge) {
    width: 3px !important;
    margin-left: 4px;
    background: var(--accent);
  }
  :global(.document-code-flash) {
    position: fixed;
    z-index: 300;
    border-radius: 4px;
    background: var(--accent-soft);
    outline: 2px solid var(--accent);
    pointer-events: none;
    animation: document-code-flash 0.9s ease-out forwards;
  }
  @keyframes document-code-flash {
    to {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    :global(.document-code-flash) {
      animation: none;
    }
  }
</style>
