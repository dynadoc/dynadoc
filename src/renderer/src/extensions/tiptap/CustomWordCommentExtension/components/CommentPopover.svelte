<script lang="ts">
  /** The window where a new comment is written, next to its text. */
  import { onDestroy } from 'svelte'
  import { _ } from 'svelte-i18n'
  import type { Editor } from '@tiptap/core'
  import { currentAuthor } from '../../../../services/currentAuthor'
  import { commentKey } from '../CustomWordCommentExtension'
  import WordCommentEditor from './WordCommentEditor.svelte'

  let { editor, close }: { editor: Editor; close: () => void } = $props()

  function save(comment: { html: string; text: string }): void {
    const range = commentKey.getState(editor.state)?.draft
    if (range) editor.commands.addWordComment(comment, currentAuthor(), range)
    close()
    // After the text: what is typed next does not replace it.
    if (range) editor.commands.setTextSelection(range.to)
    editor.view.focus()
  }

  onDestroy(() => {
    if (!editor.isDestroyed && commentKey.getState(editor.state)?.draft) {
      editor.commands.setCommentDraft(null)
    }
  })
</script>

<div class="pop-title">
  <i class="ph-light ph-chat-circle-text"></i><span>{$_('New Comment')}</span>
</div>
<WordCommentEditor
  label={$_('Write a comment…')}
  saveLabel={$_('Comment')}
  onSave={save}
  onCancel={close}
/>
