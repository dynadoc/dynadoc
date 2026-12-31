<script lang="ts">
  /** The tables of the text that calculate, as the sheets of a spreadsheet. */
  import { onMount } from 'svelte'
  import { get } from 'svelte/store'
  import { _ } from 'svelte-i18n'
  import {
    _$_activeCell,
    sheetEditorOf
  } from '../../../../../extensions/tiptap/CustomExcelTableExtension/SheetEditor'
  import {
    editsOf,
    gridOf,
    type GridSheet
  } from '../../../../../extensions/tiptap/CustomExcelTableExtension/utils/sheetWindow'
  import { _$_resolvedTheme } from '../../../../../stores/theme.store'
  import { fitGridToHost } from '../../../../../extensions/tiptap/CustomSpreadsheetExtension/utils/fitGridToHost'
  import DialogButtons from './DialogButtons.svelte'
  import { activeEditor } from './tableActions'

  let { onClose }: { onClose: () => void } = $props()

  interface Methods {
    updateSheet(sheets: GridSheet[]): void
    getAllSheets(): GridSheet[]
  }

  /** Not a file: only the tables that are open. */
  const ROOT = 'table-sheets'
  const editor = activeEditor()
  const sheets = editor && sheetEditorOf(editor.view)
  const active = get(_$_activeCell)?.table ?? sheets?.tables()[0]?.name ?? ''
  const given = gridOf(sheets?.tables() ?? [], active)
  let methods: Methods | null = null
  let _isReady = $state(false)
  let _grid = $state<HTMLElement>()

  onMount(() => {
    const events = new AbortController()
    window.addEventListener(
      'dynadoc-sheet-ready',
      (event) => {
        const { detail } = event as CustomEvent<{ rootPath: string; methods: Methods }>
        if (detail.rootPath !== ROOT) return
        methods = detail.methods
        methods.updateSheet(structuredClone(given))
        // A formula finds its cells when their sheet is already there.
        methods.updateSheet(structuredClone(given))
      },
      { signal: events.signal }
    )
    void import('../../../../../extensions/tiptap/CustomSpreadsheetExtension/components/react/ReactSpreadsheetEditor').then(
      () => (_isReady = true)
    )
    const stopFitting = fitGridToHost(_grid)
    return () => {
      events.abort()
      stopFitting()
    }
  })

  function apply(): void {
    // The field that is written in gives its text when it is left.
    ;(document.activeElement as HTMLElement | null)?.blur()
    setTimeout(() => {
      const edits = methods ? editsOf(given, methods.getAllSheets()) : []
      onClose()
      sheets?.apply(edits)
      sheets?.focus()
    }, 50)
  }
</script>

<div class="shell">
  <div class="window" role="dialog" aria-modal="true" aria-label={$_('Table Sheets')}>
    <header>
      <i class="ph-light ph-grid-nine"></i>
      <span>{$_('Table Sheets')}</span>
      <button type="button" aria-label={$_('Close')} onclick={onClose}>
        <i class="ph-light ph-x"></i>
      </button>
    </header>
    <div class="grid" bind:this={_grid}>
      {#if _isReady}
        <react-spreadsheet-editor
          root-path={ROOT}
          sheet-name={active}
          theme={$_$_resolvedTheme}
          disable-collab=""
        ></react-spreadsheet-editor>
      {:else}
        <p>{$_('Loading...')}</p>
      {/if}
    </div>
    <DialogButtons onApply={apply} {onClose} />
  </div>
</div>

<style>
  .shell {
    position: fixed;
    inset: 0;
    z-index: 1200;
    display: grid;
    place-items: center;
    background: rgb(0 0 0 / 0.18);
  }
  .window {
    display: flex;
    flex-direction: column;
    width: min(1100px, calc(100vw - 48px));
    height: min(680px, calc(100vh - 48px));
    overflow: hidden;
    border: 1px solid var(--rb-line);
    border-radius: 8px;
    background: var(--color-base-100);
    box-shadow: 0 12px 36px rgb(0 0 0 / 0.24);
    color: var(--color-base-content);
    font-family: var(--brand-font-sans);
    font-size: 12.5px;
  }
  header {
    display: flex;
    gap: 8px;
    align-items: center;
    padding: 10px 10px 8px 16px;
    font-weight: 600;
  }
  header span {
    flex: 1;
  }
  header button {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 0;
    border-radius: 4px;
    background: none;
    color: inherit;
  }
  header button:hover {
    background: var(--rb-hover);
  }
  .grid {
    position: relative;
    flex: 1;
    min-height: 0;
    border-block: 1px solid var(--rb-line);
  }
  .grid react-spreadsheet-editor {
    display: block;
    height: 100%;
  }
  .grid p {
    padding: 24px;
    text-align: center;
  }
  /* A table is added in the text, not here. */
  .grid :global(.fortune-sheettab-button:first-child) {
    display: none;
  }
  .window :global(footer) {
    display: flex;
    gap: 8px;
    padding: 12px 16px;
  }
  .window :global(footer > span) {
    flex: 1;
  }
  .window :global(.ld-button) {
    min-width: 76px;
    height: 28px;
    padding: 0 12px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
  }
  .window :global(.ld-button:hover) {
    background: var(--rb-hover);
  }
  .window :global(.ld-button.is-main) {
    border-color: transparent;
    background: var(--color-primary);
    color: var(--color-primary-content);
  }
</style>
