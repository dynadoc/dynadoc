<script lang="ts">
  /** A hidden text or a note: what it says, and what can be done with it. */
  import { _ } from 'svelte-i18n'
  import { untrack } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import { NOTE_KINDS } from '../noteKinds'

  interface Props {
    editor: Editor
    getPos: () => number | undefined
    close: () => void
  }
  let { editor, getPos, close }: Props = $props()

  let _version = $state(0)
  $effect(() => {
    const refresh = (): void => void (_version += 1)
    editor.on('transaction', refresh)
    return () => void editor.off('transaction', refresh)
  })

  const _node = $derived.by(() => {
    void _version
    const pos = getPos()
    return pos === undefined ? null : editor.state.doc.nodeAt(pos)
  })
  const _kind = $derived(NOTE_KINDS.find(({ id }) => id === _node?.attrs.kind) ?? NOTE_KINDS[0])
  const _date = $derived(_node?.attrs.at ? new Date(_node.attrs.at).toLocaleString() : '')
  const _canEdit = editor.isEditable
  const isNew = untrack(() => !_node?.attrs.value && !_node?.attrs.note)

  function change(attrs: Record<string, unknown>): void {
    const pos = getPos()
    if (pos === undefined || !_node) return
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(pos, undefined, { ..._node.attrs, ...attrs }, _node.marks)
    )
  }

  function show(): void {
    const pos = getPos()
    if (pos !== undefined) editor.commands.unsetProgrammingStyleComment(pos)
    close()
  }

  function remove(): void {
    const pos = getPos()
    if (pos !== undefined && _node)
      editor.view.dispatch(editor.state.tr.delete(pos, pos + _node.nodeSize))
    close()
  }
  const focus = (element: HTMLElement): void => {
    if (isNew) element.focus()
  }
</script>

{#if _node}
  <div class="pop-title"><i class="ph-light {_kind.icon}"></i><span>{$_(_kind.label)}</span></div>
  {#if _node.attrs.author || _date}
    <div class="pop-by">{[_node.attrs.author, _date].filter(Boolean).join(' · ')}</div>
  {/if}
  {#if _node.attrs.value}<p class="pop-text">{_node.attrs.value}</p>{/if}
  {#if _canEdit}
    <label class="pane-label" for="covered-note-text">{$_('Note for the authors')}</label>
    <textarea
      id="covered-note-text"
      class="pane-field"
      rows="2"
      placeholder={$_('Readers never see it')}
      value={_node.attrs.note}
      onchange={(event) => change({ note: event.currentTarget.value.trim() })}
      use:focus></textarea>
    <div class="pane-choices" role="group" aria-label={$_('Kind')}>
      {#each NOTE_KINDS as kind (kind.id)}
        {#if kind.id !== 'hidden' || _node.attrs.value}
          <button
            type="button"
            aria-pressed={_kind.id === kind.id}
            title={$_(kind.label)}
            aria-label={$_(kind.label)}
            onclick={() => change({ kind: kind.id })}
          >
            <i class="ph-light {kind.icon}"></i>{kind.id === 'hidden' ? '' : $_(kind.label)}
          </button>
        {/if}
      {/each}
    </div>
    <div class="pop-actions">
      {#if _node.attrs.value}
        <button type="button" class="pane-button" onclick={show}>
          <i class="ph-light ph-eye"></i>{$_('Show again')}
        </button>
      {/if}
      <button type="button" class="pane-button" onclick={remove}>
        <i class="ph-light ph-trash"></i>{$_('Delete')}
      </button>
    </div>
  {:else if _node.attrs.note}
    <p class="pop-text">{_node.attrs.note}</p>
  {/if}
{/if}
