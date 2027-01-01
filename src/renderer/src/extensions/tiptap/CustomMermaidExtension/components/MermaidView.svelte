<script lang="ts">
  import { loadMonaco } from '../../../../libs/monaco'
  import { NodeViewWrapper } from 'svelte-tiptap'
  import { _ } from 'svelte-i18n'
  import { onDestroy } from 'svelte'
  import { debounce } from 'lodash-es'
  import {
    onVariableChange,
    getVariable
  } from '../../CustomVarExtension/stores/variableManipulator'
  import { getVariableDisplayValue } from '../../CustomVarExtension/utils/variableDisplay.utils'
  import EditorHelpers from '../../../../utils/EditorHelpers'
  import { toLocalPath } from '../../../../utils/assetUrl'
  import { onBeforeSave } from '../../../../services/code/pendingCode'

  interface Props {
    node: any
    editor: any
    view: any
    getPos: () => number
    updateAttributes: (attrs: Record<string, any>) => void
    selected: boolean
    extension: any
  }

  let { node, getPos, updateAttributes, selected }: Props = $props()

  let isEditing = $state(false)
  let fileStatus = $state<'idle' | 'loading' | 'ready' | 'error'>('idle')
  let fileError = $state('')
  let fileContent = $state('')

  let resolvedCode = $state('')
  let svgContent = $state('')
  let renderError = $state('')
  let isRendering = $state(false)

  let monacoContainer = $state<HTMLDivElement | null>(null)
  let monacoEditor: any = null
  let monacoRef: any = null

  let mermaidRef: any = null
  let mermaidInit = $state(false)

  let refreshToken = $state(0)
  let variableTick = $state(0)

  const src = $derived.by(() => node?.attrs?.src || null)
  const codeAttr = $derived.by(() => node?.attrs?.code || '')
  const title = $derived.by(() => node?.attrs?.title || $_('Mermaid Diagram'))
  const isFileSource = $derived.by(() => !!src)

  const rawCode = $derived.by(() => {
    if (isFileSource) return fileContent || ''
    return codeAttr || ''
  })

  const normalizedSrc = $derived.by(() => {
    if (!src) return null
    const raw = String(src)
    return toLocalPath(raw)
  })

  function coerceToPlainText(value: any): string {
    if (value === null || value === undefined) return ''
    if (typeof value === 'string') return value
    if (typeof value === 'number' || typeof value === 'boolean') return String(value)
    if (typeof value === 'object') {
      if ('rawValue' in value || 'value' in value) {
        // A line break would end the statement of the diagram.
        return getVariableDisplayValue(value as any, { plainText: true }).replace(/\n/g, ' ')
      }
      try {
        return JSON.stringify(value)
      } catch {
        return String(value)
      }
    }
    return String(value)
  }

  function resolveVariables(input: string): string {
    if (!input || !input.includes('{')) return input || ''
    return input.replace(/\{([^{}]+)\}/g, (match, name) => {
      const key = String(name || '').trim()
      if (!key) return match
      const v = getVariable(key, undefined as any)
      if (v === undefined || v === null) return match
      const out = coerceToPlainText(v)
      return out === '' ? match : out
    })
  }

  async function ensureMermaid() {
    if (mermaidRef) return mermaidRef
    const mod = await import('mermaid')
    const resolved = (mod as any)?.default ?? mod
    mermaidRef = resolved
    return mermaidRef
  }

  async function initMermaidOnce() {
    if (mermaidInit) return
    const mermaid = await ensureMermaid()
    // Mermaid needs real colors, not the names of ours. The page is white in
    // both themes, and so is the paper.
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      suppressErrorRendering: true,
      theme: 'base',
      themeVariables: {
        fontFamily:
          'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, "Apple Color Emoji", "Segoe UI Emoji"',
        background: '#ffffff',
        primaryColor: '#e3f6f4',
        primaryBorderColor: '#0d9488',
        primaryTextColor: '#16302e',
        secondaryColor: '#eef2f7',
        tertiaryColor: '#f8fafc',
        lineColor: '#5b6b79',
        textColor: '#1f2933'
      }
    })
    mermaidInit = true
  }

  async function readFile() {
    if (!normalizedSrc) return
    fileStatus = 'loading'
    fileError = ''
    try {
      const content =
        (await (window as any)?.api?.readFileContent?.(normalizedSrc)) ??
        (await (window as any)?.api?.readFile?.(normalizedSrc, 'utf-8'))

      if (typeof content !== 'string') {
        throw new Error('Failed to read Mermaid source file')
      }
      if (content.startsWith('Error reading file:')) {
        throw new Error(content)
      }
      fileContent = content
      fileStatus = 'ready'
    } catch (err: any) {
      fileStatus = 'error'
      fileContent = ''
      fileError = String(err?.message || err || 'Unknown error')
    }
  }

  let drawing = 0

  async function renderSvg(source: string) {
    const turn = ++drawing
    const code = source.trim()
    if (!code) {
      renderError = ''
      svgContent = ''
      return
    }
    isRendering = true
    try {
      await initMermaidOnce()
      const renderId = `dynadoc-mermaid-${turn}-${Math.random().toString(16).slice(2)}`
      const res = await mermaidRef.render(renderId, code)
      if (turn !== drawing) return
      svgContent = res?.svg || ''
      renderError = ''
    } catch (err: any) {
      // While a line is being written it is often wrong: the last drawing stays.
      if (turn === drawing) renderError = String(err?.message || err)
    } finally {
      if (turn === drawing) isRendering = false
    }
  }

  const persistCode = debounce((value: string) => {
    updateAttributes({ code: value })
  }, 250)
  const stopFlush = onBeforeSave(() => persistCode.flush())

  async function ensureMonaco() {
    if (monacoRef && monacoEditor) return
    if (!monacoContainer) return
    const mod = await loadMonaco()
    if (!monacoContainer || monacoEditor) return
    monacoRef = mod

    monacoEditor = monacoRef.editor.create(monacoContainer, {
      value: codeAttr || '',
      language: 'markdown',
      readOnly: false,
      automaticLayout: true,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      wordWrap: 'on',
      fontSize: 13,
      tabSize: 2,
      scrollbar: { verticalScrollbarSize: 8 }
    })

    monacoEditor.onDidChangeModelContent(() => {
      const next = monacoEditor?.getValue?.() ?? ''
      persistCode(next)
    })
  }

  function destroyMonaco() {
    if (monacoEditor) {
      monacoEditor.dispose()
      monacoEditor = null
    }
  }

  function toggleEditMode() {
    if (isFileSource) return
    persistCode.flush()
    isEditing = !isEditing
  }

  async function refreshFromDisk() {
    if (!isFileSource) return
    refreshToken++
    await readFile()
  }

  let unsubscribeVars = () => {}
  unsubscribeVars = onVariableChange(() => {
    variableTick++
  })

  onDestroy(() => {
    try {
      unsubscribeVars?.()
    } catch {
      // ignore
    }
    stopFlush()
    persistCode.cancel()
    destroyMonaco()
  })

  $effect(() => {
    if (!isFileSource) {
      fileStatus = 'idle'
      fileError = ''
      fileContent = ''
      return
    }
    void refreshFromDisk()
  })

  $effect(() => {
    if (isFileSource) isEditing = false
  })

  $effect(() => {
    // depend on variableTick + refreshToken, even if codeAttr is unchanged
    variableTick
    refreshToken
    resolvedCode = resolveVariables(rawCode || '')
  })

  $effect(() => {
    void renderSvg(resolvedCode || '')
  })

  $effect(() => {
    if (!isEditing || isFileSource) {
      destroyMonaco()
      return
    }
    void ensureMonaco()
  })
</script>

<!-- <NodeViewWrapper
  class="node-view-mermaid my-4 block w-full rounded-xl border border-[var(--line)] bg-base-100/60 shadow-lg backdrop-blur"
> -->
<NodeViewWrapper class="node-view-mermaid my-4 block w-full">
  <div class="mermaid-node-view relative" data-source={isFileSource ? 'file' : 'internal'}>
    {#if selected}
      <!-- <div
        class="mermaid-toolbar absolute right-2 top-2 z-10 flex items-center gap-2 rounded-lg border border-[var(--line)] bg-black/40 px-2 py-1 shadow-md backdrop-blur"
      > -->
      <div
        data-no-print
        class="mermaid-toolbar absolute right-2 top-2 z-10 flex items-center gap-2 rounded-lg border border-[var(--line)] bg-base-100/90 px-2 py-1 shadow-md"
      >
        {#if !isFileSource}
          <button class="btn btn-xs btn-ghost" onclick={toggleEditMode}>
            <i class={`ph-light ${isEditing ? 'ph-eye' : 'ph-pencil-simple'}`}></i>
            {isEditing ? $_('Preview') : $_('Edit')}
          </button>
        {/if}
        <div
          class="rounded-md border border-[var(--line)] bg-base-300/30 px-2 py-1 text-[10px] uppercase tracking-[0.18em] text-base-content/70"
          title={isFileSource ? normalizedSrc || '' : $_('Stored in node attributes')}
        >
          {isFileSource ? $_('File') : $_('Internal')}
        </div>
        {#if isFileSource}
          <button
            class="btn btn-xs btn-ghost"
            onclick={refreshFromDisk}
            disabled={fileStatus === 'loading'}
          >
            <i class="ph-light ph-arrow-clockwise"></i>
            {$_('Refresh')}
          </button>
        {/if}
      </div>
    {/if}

    <!-- <div class="mermaid-header flex items-start justify-between gap-3 px-4 pt-4">
      <div class="flex items-start gap-3">
        <div
          class="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--line)] bg-black/30"
        >
          <i class="ph ph-git-branch text-[18px] text-[var(--accent-text)]"></i>
        </div>
        <div class="min-w-0">
          <div class="truncate text-[13px] font-semibold text-base-content/90">{title}</div>
          <div class="mt-1 text-[10px] text-base-content/55">
            {#if isFileSource}
              <span class="truncate">{normalizedSrc}</span>
            {:else}
              {$_('Mermaid code stored in document')}
            {/if}
          </div>
        </div>
      </div>
    </div> -->

    <div class="">
      <!-- <div class="px-4 pb-4 pt-3"> -->
      {#if isEditing && !isFileSource}
        <div
          data-no-print
          class="mermaid-editor rounded-lg border border-[var(--line)] bg-black/30"
        >
          <div class="mermaid-editor-header flex items-center justify-between px-3 py-2">
            <div class="text-[10px] uppercase tracking-[0.2em] text-base-content/60">
              {$_('Mermaid Source')}
            </div>
            <div class="text-[10px] text-base-content/45">
              {$_('Variables like {name} resolve in preview')}
            </div>
          </div>
          <div class="mermaid-monaco" bind:this={monacoContainer}></div>
        </div>
      {/if}
      <div class="mermaid-preview">
        <!-- <div class="mermaid-preview rounded-lg border border-[var(--line)] bg-black/20 p-3"> -->
        {#if fileStatus === 'error'}
          <div class="mermaid-problem" role="alert">
            <strong>{$_('The file could not be read.')}</strong>
            <span>{fileError}</span>
          </div>
        {:else if renderError}
          <div class="mermaid-problem" role="alert">
            <strong>{$_('The diagram has a mistake.')}</strong>
            <span>{renderError}</span>
          </div>
        {/if}
        {#if svgContent}
          <div class="mermaid-svg" class:is-old={!!renderError}>{@html svgContent}</div>
        {:else if renderError || fileStatus === 'error'}
          <!-- The reason is above. -->
        {:else if fileStatus === 'loading' || isRendering}
          <div class="mermaid-note">{$_('Drawing…')}</div>
        {:else}
          <div class="mermaid-note">{$_('This diagram is empty.')}</div>
        {/if}
      </div>
    </div>
  </div>
</NodeViewWrapper>

<style>
  .mermaid-monaco {
    height: 260px;
  }

  :global(.node-view-mermaid .mermaid-svg svg) {
    width: 100%;
    height: auto;
    display: block;
    margin: 0 auto;
  }

  .mermaid-svg.is-old {
    opacity: 0.45;
  }

  .mermaid-editor + .mermaid-preview {
    margin-top: 12px;
  }

  /* On the page, which is white in both themes. */
  .mermaid-note {
    color: #5b6b79;
    font-size: 12px;
  }

  .mermaid-problem {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-bottom: 10px;
    padding: 10px 12px;
    border: 1px solid #f3b4b4;
    border-radius: 8px;
    background: #fef3f3;
    color: #9b1c1c;
    font-family: var(--font-ui, system-ui, sans-serif);
    font-size: 12px;
  }

  .mermaid-problem span {
    overflow-wrap: anywhere;
    white-space: pre-wrap;
    font-family: ui-monospace, Menlo, Consolas, monospace;
    font-size: 11px;
  }

  /* :global(.node-view-mermaid .mermaid-svg .label) {
    font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial,
      'Apple Color Emoji', 'Segoe UI Emoji' !important;
  } */

  :global(.node-view-mermaid .mermaid-toolbar .btn) {
    min-height: 22px;
    height: 22px;
    padding-inline: 8px;
    gap: 6px;
  }
</style>
