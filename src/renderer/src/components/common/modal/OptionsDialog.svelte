<script lang="ts">
  /** The frame of a dialog of settings: its title, its keyboard, and the look of its fields. */
  import type { Snippet } from 'svelte'
  import { _ } from 'svelte-i18n'

  let {
    title,
    size = 'normal',
    step = false,
    onClose,
    onEnter = undefined,
    children
  }: {
    title: string
    size?: 'narrow' | 'form' | 'normal' | 'wide'
    /** Changes with what the dialog shows: the focus goes to the first field again. */
    step?: unknown
    onClose: () => void
    onEnter?: () => void
    children: Snippet
  } = $props()

  let _dialog = $state<HTMLElement>()

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onClose()
    } else if (event.key === 'Tab' && _dialog) {
      const fields = [
        ..._dialog.querySelectorAll<HTMLElement>('button, input, select, [tabindex="0"]')
      ].filter((field) => !(field as HTMLButtonElement).disabled)
      const edge = event.shiftKey ? fields[0] : fields[fields.length - 1]
      if (document.activeElement !== edge) return
      event.preventDefault()
      ;(event.shiftKey ? fields[fields.length - 1] : fields[0]).focus()
    } else if (event.key === 'Enter' && onEnter && !(event.target as Element).closest('button')) {
      event.preventDefault()
      onEnter()
    }
  }

  // Also when the step changes: the button that had the focus is gone then, and
  // the dialog would no longer hear the keyboard.
  $effect(() => {
    const first = step
      ? '.ld-body input, .ld-body button'
      : 'input[type="number"], .ld-body [aria-selected="true"], .ld-body button, .ld-body select'
    ;(_dialog?.querySelector<HTMLElement>(first) ?? _dialog)?.focus()
  })
</script>

<div class="ld-shell">
  <div
    bind:this={_dialog}
    class="ld-dialog is-{size}"
    role="dialog"
    aria-modal="true"
    aria-label={title}
    tabindex="-1"
    onkeydown={onKeydown}
  >
    <header>
      <span>{title}</span>
      <button type="button" aria-label={$_('Close')} onclick={onClose}>
        <i class="ph-light ph-x"></i>
      </button>
    </header>
    {@render children()}
  </div>
</div>

<style>
  .ld-shell {
    position: fixed;
    inset: 0;
    z-index: 1200;
    display: grid;
    place-items: center;
    background: rgb(0 0 0 / 0.18);
  }
  .ld-dialog {
    box-sizing: border-box;
    width: 560px;
    max-width: calc(100vw - 24px);
    max-height: calc(100vh - 24px);
    overflow-y: auto;
    border: 1px solid var(--rb-line);
    border-radius: 8px;
    outline: none;
    background: var(--color-base-100);
    box-shadow: 0 12px 36px rgb(0 0 0 / 0.24);
    color: var(--color-base-content);
    font-family: var(--brand-font-sans);
    font-size: 12.5px;
  }
  .ld-dialog.is-wide {
    width: 640px;
  }
  .ld-dialog.is-form {
    width: 430px;
  }
  .ld-dialog.is-narrow {
    width: 340px;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 10px 8px 16px;
    font-weight: 600;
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
  .ld-dialog :global(.ld-body) {
    padding: 14px 16px 0;
  }
  .ld-dialog :global(.ld-form) {
    display: grid;
    gap: 10px;
  }
  .ld-dialog :global(.ld-choice) {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .ld-dialog :global(:is(input[type='radio'], input[type='checkbox'])) {
    margin: 0;
    accent-color: var(--color-primary);
  }
  .ld-dialog :global(:is(.ld-choice, .ld-field):has(> :disabled)),
  .ld-dialog :global(.ld-button:disabled) {
    opacity: 0.55;
  }
  .ld-dialog :global(.ld-field) {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .ld-dialog :global(:is(input:not([type='radio'], [type='checkbox'], [type='color']), select)) {
    box-sizing: border-box;
    min-width: 0;
    height: 26px;
    padding: 0 6px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    outline: none;
    background: var(--color-base-100);
    color: inherit;
    font: inherit;
  }
  .ld-dialog :global(:is(input, select, button):focus-visible) {
    border-color: var(--color-primary);
    outline: 1px solid var(--color-primary);
  }
  .ld-dialog :global(input[type='number']) {
    width: 76px;
  }
  .ld-dialog :global(footer) {
    display: flex;
    gap: 8px;
    padding: 16px;
  }
  .ld-dialog :global(footer > span) {
    flex: 1;
  }
  .ld-dialog :global(.ld-button) {
    min-width: 76px;
    height: 28px;
    padding: 0 12px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    background: none;
    color: inherit;
    font: inherit;
  }
  .ld-dialog :global(.ld-button:hover:enabled) {
    background: var(--rb-hover);
  }
  .ld-dialog :global(.ld-button.is-main) {
    border-color: transparent;
    background: var(--color-primary);
    color: var(--color-primary-content);
  }
</style>
