<script module lang="ts">
  /** What was last written to a file from here, to tell it from a change made elsewhere. */
  export const savedTexts = new Map<string, string>()
</script>

<script lang="ts">
  import { nodeApi } from '../../utils/shims/node'
  import { _ } from 'svelte-i18n'
  import { onDestroy, untrack } from 'svelte'
  import type * as monaco from 'monaco-editor'
  import hljs from 'highlight.js/lib/common'
  import ScrollGuardOverlay from '../../components/common/interaction/ScrollGuardOverlay.svelte'
  import MissingFilePlaceholder from './MissingFilePlaceholder.svelte'
  import EditorHelpers from '../../utils/EditorHelpers'
  import { toLocalPath } from '../../utils/assetUrl'
  import { loadMonaco, MONACO_FONT, type Monaco } from '../../libs/monaco'
  import Utils from '../../utils/Utils'
  import { DocumentModel } from '../../models/Document'
  import { isInside } from '../../services/document/documentFiles'
  import { _$_documentEditorsList } from '../../stores/editor.store'

  interface Props {
    __value?: string
    __language?: string | null
    __src?: string | null
    __editable?: boolean
    __options?: Record<string, any>
    __showToolbar?: boolean
    __showStatusBar?: boolean
    __height?: string
    __guarded?: boolean
  }

  let {
    __value = '',
    __language = null,
    __src = null,
    __editable = true,
    __options = {},
    __showToolbar = true,
    __showStatusBar = true,
    __height = '100%',
    __guarded = false
  }: Props = $props()

  const SAVE_AFTER_MS = 600

  let container = $state<HTMLDivElement | null>(null)
  let editor = $state.raw<monaco.editor.IStandaloneCodeEditor | null>(null)
  let monacoMod: Monaco | null = null
  const normalizedPath = $derived.by(() => {
    if (!__src) return ''
    const raw = toLocalPath(__src)
    return raw.split('?')[0]
  })
  const isExternalUrl = $derived.by(() => /^(blob:|data:|https?:)/i.test(__src || ''))
  let exists = $state<boolean | 'checking'>('checking')

  // Only the files of the document are changed from here, and they are saved
  // as they are typed, like the document. Any other file is only shown: what
  // was typed in it used to be lost without a word.
  const canEdit = $derived.by(() => {
    if (!__editable) return false
    if (!normalizedPath) return true
    if (isExternalUrl) return false
    return _$_documentEditorsList
      .getList()
      .some(
        ({ document }) =>
          isInside(document?.cachePath, normalizedPath) &&
          document.openMode !== DocumentModel.OpenMode.READ
      )
  })

  $effect(() => {
    const currentPath = normalizedPath
    if (!currentPath || isExternalUrl) {
      exists = true
      return
    }
    exists = 'checking'
    let isCurrent = true
    void (async () => {
      let found = true
      try {
        if (nodeApi.fsPromises?.exists) found = await nodeApi.fsPromises.exists(currentPath)
        else if (nodeApi.fs?.existsSync) found = nodeApi.fs.existsSync(currentPath)
      } catch {
        found = false
      }
      if (isCurrent) exists = found
    })()
    return () => (isCurrent = false)
  })

  let currentLanguage = $state('plaintext')
  let minimapEnabled = $state(false)
  let wordWrap = $state<'on' | 'off'>('on')
  let place = $state({ line: 1, column: 1 })
  let saveState = $state<'none' | 'waiting' | 'saved' | 'failed'>('none')
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  /** Set while this component writes in the editor itself. */
  let isLoading = false

  async function save(): Promise<void> {
    clearTimeout(saveTimer)
    saveTimer = undefined
    if (saveState !== 'waiting' || !editor || !openPath) return
    const text = editor.getValue()
    try {
      savedTexts.set(openPath, text)
      await EditorHelpers.writeFileEnsuringDirAsync(openPath, text, 'utf8')
      if (editor?.getValue() === text) saveState = 'saved'
    } catch (error) {
      console.error('The file could not be saved', error)
      saveState = 'failed'
    }
  }

  const EXTENSIONS: Record<string, string> = {
    js: 'javascript',
    mjs: 'javascript',
    jsx: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    py: 'python',
    html: 'html',
    htm: 'html',
    svg: 'xml',
    xml: 'xml',
    css: 'css',
    scss: 'scss',
    less: 'less',
    json: 'json',
    md: 'markdown',
    yml: 'yaml',
    yaml: 'yaml',
    cpp: 'cpp',
    c: 'c',
    cs: 'csharp',
    java: 'java',
    php: 'php',
    rb: 'ruby',
    go: 'go',
    rs: 'rust',
    swift: 'swift',
    kt: 'kotlin',
    sql: 'sql',
    sh: 'shell',
    bash: 'shell',
    zsh: 'shell',
    ps1: 'powershell',
    tex: 'latex',
    bib: 'bibtex',
    sty: 'latex',
    cls: 'latex'
  }

  function detectLanguage(text: string): string {
    if (__language) return __language
    const extension = normalizedPath.split('.').pop()?.toLowerCase()
    if (extension && EXTENSIONS[extension]) return EXTENSIONS[extension]
    try {
      const { language } = hljs.highlightAuto(text.slice(0, 20_000))
      if (language) return EXTENSIONS[language] || language
    } catch {
      // ignore
    }
    return 'plaintext'
  }

  let openPath = ''

  /** Creates the editor for this file or text. Returns what ends it. */
  function start(target: HTMLDivElement, path: string, editable: boolean): () => void {
    let isCurrent = true
    void (async () => {
      let text = untrack(() => __value) || ''
      if (path) text = (await window.api.readFileContent(path).catch(() => '')) || ''
      monacoMod = await loadMonaco()
      if (!isCurrent) return
      openPath = path
      currentLanguage = detectLanguage(text)
      const created = monacoMod.editor.create(target, {
        value: text,
        language: currentLanguage,
        readOnly: !editable,
        automaticLayout: true,
        minimap: { enabled: untrack(() => minimapEnabled) },
        scrollBeyondLastLine: false,
        wordWrap: untrack(() => wordWrap),
        fontFamily: MONACO_FONT,
        fontSize: 13,
        tabSize: 2,
        fixedOverflowWidgets: true,
        scrollbar: { verticalScrollbarSize: 8, alwaysConsumeMouseWheel: false },
        ...untrack(() => __options)
      })
      created.onDidChangeModelContent(() => {
        if (isLoading) return
        __value = created.getValue()
        if (!path) return
        saveState = 'waiting'
        clearTimeout(saveTimer)
        saveTimer = setTimeout(save, SAVE_AFTER_MS)
      })
      created.onDidChangeCursorPosition(({ position }) => {
        place = { line: position.lineNumber, column: position.column }
      })
      saveState = 'none'
      editor = created
    })()
    return () => {
      isCurrent = false
      void save()
      const model = editor?.getModel()
      editor?.dispose()
      model?.dispose()
      editor = null
    }
  }

  function toggleMinimap() {
    minimapEnabled = !minimapEnabled
    editor?.updateOptions({ minimap: { enabled: minimapEnabled } })
  }

  function toggleWordWrap() {
    wordWrap = wordWrap === 'on' ? 'off' : 'on'
    editor?.updateOptions({ wordWrap })
  }

  function formatDocument() {
    editor?.getAction('editor.action.formatDocument')?.run()
  }

  const stopSaving = Utils.registerWriteFlusher(save)
  onDestroy(stopSaving)

  $effect(() => {
    const target = container
    const path = normalizedPath
    const editable = canEdit
    void __language
    if (!target || (path && exists !== true)) return
    return start(target, path, editable)
  })

  // The text given by the caller changed.
  $effect(() => {
    const value = __value
    if (!editor || normalizedPath || value === editor.getValue()) return
    isLoading = true
    const view = editor.saveViewState()
    editor.setValue(value || '')
    if (view) editor.restoreViewState(view)
    isLoading = false
  })
</script>

{#if normalizedPath && !exists}
  <MissingFilePlaceholder
    __title={$_('File missing')}
    __subtitle={$_('The source file could not be found.')}
    __path={normalizedPath}
  />
{:else if normalizedPath && exists === 'checking'}
  <div
    class="h-48 bg-[color-mix(in_srgb,var(--color-base-white)_5%,transparent)] animate-pulse rounded-lg flex items-center justify-center border border-[var(--line)]"
  >
    <i class="ph-bold ph-circle-notch animate-spin text-[var(--muted)]"></i>
  </div>
{:else}
  <div class="code-editor-core" style={`height: ${__height};`}>
    {#if __showToolbar}
      <div class="core-toolbar">
        <div class="left">
          <span class="label">{currentLanguage}</span>
          {#if !canEdit}<span class="quiet">{$_('Read only')}</span>{/if}
        </div>
        <div class="right">
          <button type="button" class="core-button" onclick={toggleWordWrap}>
            {wordWrap === 'on' ? $_('Wrap') : $_('No Wrap')}
          </button>
          <button type="button" class="core-button" onclick={toggleMinimap}>
            {minimapEnabled ? $_('Hide Minimap') : $_('Show Minimap')}
          </button>
          {#if canEdit}
            <button type="button" class="core-button" onclick={formatDocument}>
              {$_('Format')}
            </button>
          {/if}
        </div>
      </div>
    {/if}
    <!-- data-own-events: the document leaves the mouse and the keys to this part. -->
    <div class="code-place" data-own-events>
      {#if __guarded}
        <ScrollGuardOverlay message={$_('Click to scroll/edit')} onunlock={() => editor?.focus()}>
          <div bind:this={container} class="code-surface"></div>
        </ScrollGuardOverlay>
      {:else}
        <div bind:this={container} class="code-surface"></div>
      {/if}
    </div>
    {#if __showStatusBar}
      <div class="core-status">
        <div class="left">
          <span>{$_('UTF-8')}</span>
          <span class="dot">•</span>
          <span>{currentLanguage}</span>
          {#if saveState === 'waiting'}
            <span>{$_('Saving…')}</span>
          {:else if saveState === 'saved'}
            <span class="saved">{$_('Saved')}</span>
          {:else if saveState === 'failed'}
            <span class="failed">{$_('The file could not be saved.')}</span>
          {/if}
        </div>
        <div class="right">
          {$_('Line {line}, column {column}', { values: place })}
        </div>
      </div>
    {/if}
  </div>
{/if}

<style>
  .code-editor-core {
    display: flex;
    flex-direction: column;
    background: var(--panel);
    color: var(--text);
    border: 1px solid var(--line);
    border-radius: 8px;
    overflow: hidden;
  }
  .core-toolbar,
  .core-status {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 4px 8px;
    background: var(--chrome, var(--panel));
    font-size: 11px;
    color: var(--muted);
  }
  .core-toolbar {
    border-bottom: 1px solid var(--line);
  }
  .core-status {
    border-top: 1px solid var(--line);
  }
  .left,
  .right {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .label {
    font-weight: 600;
    color: var(--accent-text);
  }
  .core-button {
    padding: 3px 8px;
    border-radius: 5px;
    color: var(--text);
  }
  .core-button:hover {
    background: var(--hover);
  }
  .code-place {
    flex: 1;
    min-height: 200px;
  }
  .code-surface {
    height: 100%;
  }
  .saved {
    color: var(--accent-text);
  }
  .failed {
    color: #d9364f;
  }
  .dot {
    opacity: 0.4;
  }
</style>
