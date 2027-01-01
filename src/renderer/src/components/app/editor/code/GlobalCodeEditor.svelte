<script lang="ts">
  // The large editor for one piece of code: a code block, or a file of the
  // document. Nothing is kept until it is saved.

  import { onDestroy, onMount, tick } from 'svelte'
  import { _ } from 'svelte-i18n'
  import type * as monaco from 'monaco-editor'
  import toast from 'svelte-hot-french-toast'
  import {
    _$_monacoEditorModal,
    type MonacoModalData
  } from '../../../../extensions/tiptap/CustomMonacoCodeBlockExtension/stores/monacoCode.store'
  import EditorHelpers from '../../../../utils/EditorHelpers'
  import { nodeApi } from '../../../../utils/shims/node'
  import { loadMonaco, MONACO_FONT } from '../../../../libs/monaco'
  import { openConfirmModal } from '../../../../stores/confirmModal.store'
  import { isTerminalAvailable, openTerminal } from '../../../../stores/terminal.store'

  const SHELLS = ['shell', 'bash', 'sh', 'zsh', 'powershell', 'bat']

  let dialogEl: HTMLDialogElement
  let host = $state<HTMLDivElement | null>(null)
  let editor: monaco.editor.IStandaloneCodeEditor | null = null
  let data = $state.raw<MonacoModalData | null>(null)
  let original = ''
  let isChanged = $state(false)
  let isSaving = false

  let title = $derived(
    data?.fileRelativePath
      ? $_('Editing {fileRelativePath}', { values: { fileRelativePath: data.fileRelativePath } })
      : data?.filePath
        ? data.filePath.split(/[\\/]/).pop()
        : $_('Code editor')
  )
  let isShell = $derived(isTerminalAvailable && SHELLS.includes(data?.language || ''))

  async function readOriginal(asked: MonacoModalData): Promise<string> {
    if (!asked.filePath) return asked.content ?? ''
    if (!(await nodeApi.fsPromises?.exists(asked.filePath))) return ''
    return (await nodeApi.fsPromises.readFile(asked.filePath, 'utf8')) || ''
  }

  async function open(asked: MonacoModalData): Promise<void> {
    data = asked
    isChanged = false
    try {
      original = await readOriginal(asked)
    } catch (error) {
      console.error('[GlobalCodeEditor] failed to read file:', asked.filePath, error)
      toast.error($_('The file could not be read.'))
      _$_monacoEditorModal.close()
      return
    }
    if (data !== asked) return
    if (!dialogEl.open) dialogEl.showModal()
    const loaded = await loadMonaco()
    await tick()
    if (data !== asked || !host) return
    end()
    editor = loaded.editor.create(host, {
      value: original,
      language: asked.language,
      automaticLayout: true,
      fontFamily: MONACO_FONT,
      fontSize: 13,
      tabSize: 2,
      scrollBeyondLastLine: false,
      minimap: { enabled: false },
      padding: { top: 10, bottom: 10 }
    })
    editor.onDidChangeModelContent(() => (isChanged = editor?.getValue() !== original))
    editor.focus()
  }

  function end(): void {
    const model = editor?.getModel()
    editor?.dispose()
    model?.dispose()
    editor = null
  }

  function leave(code: string): void {
    const closed = data
    data = null
    end()
    if (dialogEl?.open) dialogEl.close()
    _$_monacoEditorModal.close()
    closed?.onClose?.(code, closed.filePath, closed.fileRelativePath)
  }

  async function save(): Promise<void> {
    if (!editor || !data || isSaving) return
    const { filePath, fileRelativePath, onSave } = data
    const code = editor.getValue()
    isSaving = true
    try {
      if (filePath) await EditorHelpers.writeFileEnsuringDirAsync(filePath, code, 'utf8')
    } catch (error) {
      console.error('[GlobalCodeEditor] failed to save file:', filePath, error)
      toast.error($_('The file could not be saved.'))
      return
    } finally {
      isSaving = false
    }
    onSave?.(code, filePath, fileRelativePath)
    leave(code)
  }

  async function cancel(): Promise<void> {
    if (isChanged) {
      // A dialog of the browser lies above everything: it waits below the question.
      dialogEl.close()
      const discard = await openConfirmModal({
        title: $_('Discard the changes?'),
        message: $_('The code you changed is not saved.'),
        confirmText: $_('Discard'),
        cancelText: $_('Keep editing'),
        destructive: true
      })
      if (!discard) {
        dialogEl.showModal()
        editor?.focus()
        return
      }
    }
    leave(original)
  }

  function sendToTerminal(): void {
    const selection = editor?.getSelection()
    const selected = selection && editor?.getModel()?.getValueInRange(selection)
    const text = (selected || editor?.getValue() || '').trimEnd()
    if (!text) return
    void save()
    openTerminal({ text })
  }

  function onKey(event: KeyboardEvent): void {
    const isSave = (event.metaKey || event.ctrlKey) && !event.altKey && event.code === 'KeyS'
    if (!dialogEl?.open || !isSave) return
    event.preventDefault()
    event.stopImmediatePropagation()
    void save()
  }

  onMount(() => {
    const unsubscribe = _$_monacoEditorModal.data.subscribe((next) => {
      if (next && next !== data) void open(next)
      else if (!next && data) leave(original)
    })
    return unsubscribe
  })
  onDestroy(end)
</script>

<svelte:window onkeydowncapture={onKey} />

<dialog
  bind:this={dialogEl}
  class="modal"
  oncancel={(event) => {
    event.preventDefault()
    void cancel()
  }}
>
  <div class="modal-box code-dialog">
    <header>
      <i class="ph-light ph-code" aria-hidden="true"></i>
      <h3>
        {title}{#if isChanged}<span class="changed"> •</span>{/if}
      </h3>
      <span class="language">{data?.language || ''}</span>
    </header>
    <div bind:this={host} class="code"></div>
    <footer>
      {#if isShell}
        <button type="button" class="btn btn-sm btn-ghost" onclick={sendToTerminal}>
          <i class="ph-light ph-terminal-window" aria-hidden="true"></i>
          {$_('Send to terminal')}
        </button>
      {/if}
      <span class="space"></span>
      <button type="button" class="btn btn-sm btn-ghost" onclick={cancel}>{$_('Cancel')}</button>
      <button type="button" class="btn btn-sm btn-primary" onclick={save}>{$_('Save')}</button>
    </footer>
  </div>
</dialog>

<style>
  /* It fades in, but it must be there at once: what is hidden cannot take the keyboard. */
  dialog[open] {
    visibility: visible;
    transition-property: opacity;
  }
  .code-dialog {
    display: flex;
    flex-direction: column;
    width: min(1040px, 94vw);
    max-width: none;
    height: min(720px, 86vh);
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--line);
    background: var(--panel);
    color: var(--text);
  }
  header,
  footer {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: none;
    padding: 10px 16px;
  }
  header {
    border-bottom: 1px solid var(--line);
  }
  footer {
    border-top: 1px solid var(--line);
  }
  h3 {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 14px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .changed {
    color: var(--accent-text);
  }
  .language {
    color: var(--muted);
    font-size: 12px;
  }
  .code {
    flex: 1;
    min-height: 0;
  }
  .space {
    flex: 1;
  }
</style>
