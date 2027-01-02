<script lang="ts">
  /** Who made the change under the pointer, and when: to accept or reject it there. */
  import { _ } from 'svelte-i18n'
  import type { Editor } from '@tiptap/core'
  import { settleChange } from '../../../../services/review'
  import { changesOf } from '../reviewLook'
  import ChangeText from './ChangeText.svelte'

  let { editor, id, close }: { editor: Editor; id: string; close: () => void } = $props()

  // It is closed when the text changes.
  // svelte-ignore state_referenced_locally
  const changes = changesOf(editor.state.doc).filter((change) => change.id === id)

  function settle(isAccepted: boolean): void {
    settleChange(id, isAccepted)
    close()
    editor.view.focus()
  }
</script>

{#each changes as change (change.kind)}
  <ChangeText {editor} {change} />
{/each}
{#if editor.isEditable}
  <div class="pop-actions">
    <button type="button" class="pane-button" onclick={() => settle(true)}>
      <i class="ph-light ph-check"></i>{$_('Accept')}
    </button>
    <button type="button" class="pane-button" onclick={() => settle(false)}>
      <i class="ph-light ph-x"></i>{$_('Reject')}
    </button>
  </div>
{/if}
