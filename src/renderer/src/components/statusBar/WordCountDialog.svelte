<script lang="ts">
  /** The numbers of the document, and of what is selected in it. */
  import { _ } from 'svelte-i18n'
  import type { Editor } from '@tiptap/core'
  import OptionsDialog from '../common/modal/OptionsDialog.svelte'
  import { _$_wysiwygEditorsList } from '../../stores/editor.store'
  import { _$_isWordCount } from '../../stores/documentView.store'
  import { pageEdges } from '../../extensions/tiptap/CustomPaginationExtension/pageLayout'
  import { documentText, isTextSelected } from '../../services/view/documentText'
  import { countText, type TextCount } from '../../services/view/wordCount'

  const editor = _$_wysiwygEditorsList.getDisplayedEntry()?.editor as Editor | undefined
  const close = (): void => _$_isWordCount.set(false)

  const count = (from: number, to: number): TextCount =>
    countText(documentText(editor!.state.doc, from, to))

  const whole = editor ? count(0, editor.state.doc.content.size) : null
  const selection = editor?.state.selection
  const part = selection && isTextSelected(selection) ? count(selection.from, selection.to) : null
  const isPaginated = editor?.view.dom.matches('.rm-with-pagination:not([rm-pagination-disabled])')
  const pages = editor && isPaginated ? pageEdges(editor.view.dom).length : 0

  const ROWS: [keyof TextCount, string][] = [
    ['words', 'Words'],
    ['charactersNoSpaces', 'Characters (no spaces)'],
    ['characters', 'Characters (with spaces)'],
    ['paragraphs', 'Paragraphs'],
    ['asian', 'Asian characters']
  ]
  const number = (value: number): string => new Intl.NumberFormat().format(value)
</script>

<OptionsDialog title={$_('Word Count')} size="narrow" onClose={close} onEnter={close}>
  <div class="ld-body">
    {#if whole}
      <table>
        {#if part}
          <thead>
            <tr><td></td><th>{$_('Selection')}</th><th>{$_('Document')}</th></tr>
          </thead>
        {/if}
        <tbody>
          {#if pages}
            <tr>
              <th>{$_('Pages')}</th>
              {#if part}<td></td>{/if}
              <td>{number(pages)}</td>
            </tr>
          {/if}
          {#each ROWS as [id, name] (id)}
            <tr data-count={id}>
              <th>{$_(name)}</th>
              {#if part}<td>{number(part[id])}</td>{/if}
              <td>{number(whole[id])}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  </div>
  <footer>
    <span></span>
    <button type="button" class="ld-button is-main" onclick={close}>{$_('Close')}</button>
  </footer>
</OptionsDialog>

<style>
  table {
    width: 100%;
  }
  th,
  td {
    padding: 6px 0 6px 16px;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  th {
    font-weight: 400;
  }
  tbody th {
    padding-left: 0;
    text-align: left;
  }
  tr + tr {
    border-top: 1px solid var(--rb-line);
  }
</style>
