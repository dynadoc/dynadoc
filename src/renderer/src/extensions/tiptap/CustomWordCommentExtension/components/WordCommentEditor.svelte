<script lang="ts">
  /** Where a comment or a reply is written. */
  import { onMount } from 'svelte'
  import { _ } from 'svelte-i18n'
  import { Editor } from '@tiptap/core'
  import { StarterKit } from '@tiptap/starter-kit'
  import { sanitizeCommentHtml } from '../../../../utils/commentHtml'

  interface Props {
    value?: string
    label: string
    saveLabel: string
    onSave: (comment: { html: string; text: string }) => void
    onCancel?: () => void
  }
  let { value = '', label, saveLabel, onSave, onCancel }: Props = $props()

  let _element: HTMLElement
  let _editor: Editor | null = null
  let _isEmpty = $state(true)
  let _on = $state<Record<string, boolean>>({})

  const LOOKS = [
    { id: 'bold', label: 'Bold', icon: 'ph-text-b' },
    { id: 'italic', label: 'Italic', icon: 'ph-text-italic' },
    { id: 'underline', label: 'Underline', icon: 'ph-text-underline' },
    { id: 'bulletList', label: 'Bullet List', icon: 'ph-list-bullets' }
  ] as const

  const toggle = (id: (typeof LOOKS)[number]['id']): void => {
    const chain = _editor?.chain().focus()
    if (id === 'bold') chain?.toggleBold().run()
    else if (id === 'italic') chain?.toggleItalic().run()
    else if (id === 'underline') chain?.toggleUnderline().run()
    else chain?.toggleBulletList().run()
  }

  function save(): void {
    const text = _editor?.getText({ blockSeparator: '\n' }).trim()
    if (_editor && text) onSave({ html: _editor.getHTML(), text })
  }

  onMount(() => {
    const read = (): void => {
      _isEmpty = !_editor?.getText().trim()
      _on = Object.fromEntries(LOOKS.map(({ id }) => [id, _editor?.isActive(id) ?? false]))
    }
    _editor = new Editor({
      element: _element,
      extensions: [StarterKit.configure({ heading: false, codeBlock: false })],
      content: sanitizeCommentHtml(value),
      editorProps: {
        attributes: { 'aria-label': label, role: 'textbox', 'aria-multiline': 'true' },
        handleKeyDown: (_view, event) => {
          if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return false
          save()
          return true
        }
      },
      // Leaving the field is a transaction too, sometimes while it is taken away.
      onTransaction: ({ transaction }) => {
        if (transaction.getMeta('blur') === undefined) read()
      }
    })
    // The window that holds it is placed first: focusing at once would scroll the page.
    requestAnimationFrame(() => _editor?.commands.focus('end', { scrollIntoView: false }))
    read()
    return () => _editor?.destroy()
  })
</script>

<!-- Its keys are for the comment, not for the document behind. -->
<div
  class="comment-editor"
  role="presentation"
  onkeydown={(event) => {
    if (event.key === 'Escape' && onCancel) onCancel()
    event.stopPropagation()
  }}
>
  <div class="comment-field">
    <div bind:this={_element}></div>
    {#if _isEmpty}<span class="comment-hint" aria-hidden="true">{label}</span>{/if}
  </div>
  <div class="comment-tools">
    {#each LOOKS as look (look.id)}
      <button
        type="button"
        class="pane-icon"
        title={$_(look.label)}
        aria-label={$_(look.label)}
        aria-pressed={_on[look.id] ?? false}
        onmousedown={(event) => event.preventDefault()}
        onclick={() => toggle(look.id)}
      >
        <i class="ph-light {look.icon}"></i>
      </button>
    {/each}
    <span></span>
    {#if onCancel}
      <button type="button" class="pane-button" onclick={onCancel}>{$_('Cancel')}</button>
    {/if}
    <button type="button" class="pane-button is-main" disabled={_isEmpty} onclick={save}>
      {saveLabel}
    </button>
  </div>
</div>
