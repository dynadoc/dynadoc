<script lang="ts">
  import { untrack } from 'svelte'
  import { _ } from 'svelte-i18n'
  import type { Editor } from '@tiptap/core'
  import { _$_wysiwygEditorsList } from '../../../stores/editor.store'
  import { _$_activeDocKind } from '../../../stores/docKind.store'
  import { _$_phoneToolsOpen, _$_phoneView } from '../../../stores/mobileView.store'
  import { GenericFormatingEditorCommands as commands } from '../../common/actions/formatting'
  import { _$_findBar } from '../../../extensions/tiptap/CustomFindReplaceExtension/findBar.store'
  import { fluentUIcons } from '../../common/icons/Icons'

  type Tool = {
    label: string
    icon?: string
    /** Raw SVG markup, used instead of `icon`. */
    svg?: string
    action: () => unknown
    /** A list, or how the text style says it: bold is a weight, and not a mark. */
    isOn?: string | [attribute: string, value: RegExp]
  }

  /** In a text, a bar over it. The search of the side bar would cover it. */
  const search = (): void => {
    if (_kind === 'writer' || _kind === 'form') {
      _$_findBar.update((state) => ({ ...state, open: true }))
    } else void commands.search()
  }

  const history: Tool[] = [
    { label: 'Undo', icon: 'ph-arrow-u-up-left', action: () => commands.undo() },
    { label: 'Redo', icon: 'ph-arrow-u-up-right', action: () => commands.redo() }
  ]
  const text: Tool[] = [
    {
      label: 'Bold',
      icon: 'ph-text-b',
      action: () => commands.bold(),
      isOn: ['fontWeight', /^(bold|[6-9]00)/]
    },
    {
      label: 'Italic',
      icon: 'ph-text-italic',
      action: () => commands.italic(),
      isOn: ['fontStyle', /italic|oblique/]
    },
    {
      label: 'Underline',
      icon: 'ph-text-underline',
      action: () => commands.underline(),
      isOn: ['textDecoration', /underline/]
    },
    {
      label: 'Strikethrough',
      icon: 'ph-text-strikethrough',
      action: () => commands.strike(),
      isOn: ['textDecoration', /line-through/]
    }
  ]
  const paragraph: Tool[] = [
    {
      label: 'Bullets',
      icon: 'ph-list-bullets',
      action: () => commands.bulletList(),
      isOn: 'bulletList'
    },
    {
      label: 'Numbering',
      icon: 'ph-list-numbers',
      action: () => commands.orderedList(),
      isOn: 'orderedList'
    },
    { label: 'Decrease Indent', icon: 'ph-text-outdent', action: () => commands.outdent() },
    { label: 'Increase Indent', icon: 'ph-text-indent', action: () => commands.indent() }
  ]
  const align: Tool[] = [
    { label: 'Align Left', icon: 'ph-text-align-left', action: () => commands.alignLeft() },
    { label: 'Align Center', icon: 'ph-text-align-center', action: () => commands.alignCenter() },
    { label: 'Align Right', icon: 'ph-text-align-right', action: () => commands.alignRight() }
  ]
  const insert: Tool[] = [
    { label: 'Picture', icon: 'ph-image', action: () => commands.insertImageFromDevice() },
    { label: 'Search', icon: 'ph-magnifying-glass', action: search }
  ]
  const direction: Tool[] = [
    {
      label: 'Paragraph Direction Left',
      svg: fluentUIcons.fluentUIconTextParagraphDirectionLeft,
      action: () => commands.setDirectionLTR()
    },
    {
      label: 'Paragraph Direction Right',
      svg: fluentUIcons.fluentUIconTextParagraphDirectionRight,
      action: () => commands.setDirectionRTL()
    }
  ]

  const _kind = $derived($_$_activeDocKind ?? 'writer')
  const _groups = $derived(
    _kind === 'sheets'
      ? [history, text.slice(0, 3), align, insert.slice(1)]
      : _kind === 'design'
        ? [history]
        : [history, text, paragraph, align, insert, direction]
  )

  const activeEntry = _$_wysiwygEditorsList.getActive()
  const _editor = $derived($activeEntry?.editor ?? null)
  let _version = $state(0)
  $effect(() => {
    const editor = _editor
    if (!editor) return undefined
    let frame = 0
    const look = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => _version++)
    }
    editor.on('transaction', look)
    return () => {
      cancelAnimationFrame(frame)
      editor.off('transaction', look)
    }
  })
  const isOn = (tool: Tool): boolean => {
    void _version
    if (!tool.isOn || !_editor || _editor.isDestroyed) return false
    if (typeof tool.isOn === 'string') return _editor.isActive(tool.isOn)
    const [attribute, value] = tool.isOn
    return value.test(String(_editor.getAttributes('textStyle')[attribute] ?? ''))
  }

  // A tool gives the focus back to the text, and the focus opens the keyboard. The tools
  // take its place, as in the office apps for phones: the text has the focus without it.
  $effect(() => {
    // Untracked: the focus that is moved also says which text is the active one, and
    // this would run again for it, without end.
    if ($_$_phoneToolsOpen) return untrack(() => typeWithoutKeyboard(_editor))
    return undefined
  })

  function typeWithoutKeyboard(editor: Editor | null): (() => void) | undefined {
    const dom = editor && !editor.isDestroyed ? editor.view.dom : null
    // A cell of a sheet, or another field: it keeps its keyboard until it is left.
    if (document.activeElement !== dom) hideKeyboard()
    if (!dom) return undefined
    const focusAgain = (): void => {
      if (document.activeElement !== dom) return
      dom.blur()
      // Android sees only a focus that was away for a moment. Safari opens the keyboard
      // only while the finger is handled.
      if (/Android/.test(navigator.userAgent)) {
        setTimeout(() => dom.isConnected && dom.focus({ preventScroll: true }), 80)
      } else dom.focus({ preventScroll: true })
    }
    dom.setAttribute('inputmode', 'none')
    focusAgain()
    const type = (): void => _$_phoneToolsOpen.set(false)
    dom.addEventListener('click', type)
    return () => {
      dom.removeEventListener('click', type)
      dom.removeAttribute('inputmode')
      focusAgain()
    }
  }

  // The keyboard and the tools do not fit together, unless one types in the tools.
  let _root: HTMLElement
  $effect(() => {
    const observer = new MutationObserver(() => {
      const hasKeyboard = document.documentElement.hasAttribute('data-keyboard')
      if (hasKeyboard && !_root.contains(document.activeElement)) _$_phoneToolsOpen.set(false)
    })
    observer.observe(document.documentElement, { attributeFilter: ['data-keyboard'] })
    return () => observer.disconnect()
  })

  function hideKeyboard(): void {
    ;(document.activeElement as HTMLElement | null)?.blur()
  }
</script>

<div class="mobile-ribbon" bind:this={_root}>
  <!-- The text keeps its selection, and the keyboard, while a tool is used. -->
  <div
    class="mobile-ribbon-bar"
    role="presentation"
    onmousedown={(event) => event.preventDefault()}
  >
    <button
      type="button"
      class="mr-tools"
      class:is-on={$_$_phoneToolsOpen}
      aria-expanded={$_$_phoneToolsOpen}
      onclick={() => _$_phoneToolsOpen.update((open) => !open)}
    >
      <i class="ph-light {$_$_phoneToolsOpen ? 'ph-keyboard' : 'ph-squares-four'}"></i>
      <span>{$_('Tools')}</span>
    </button>
    <div class="mr-scroll">
      {#each _groups as group, index (index)}
        <div class="mr-group">
          {#each group as tool (tool.label)}
            <button
              type="button"
              class:is-on={isOn(tool)}
              aria-pressed={tool.isOn ? isOn(tool) : undefined}
              aria-label={$_(tool.label)}
              onclick={tool.action}
            >
              {#if tool.svg}
                <!-- bundled Fluent UI icon markup, not user content -->
                <!-- eslint-disable-next-line svelte/no-at-html-tags -->
                <span class="mr-svg" aria-hidden="true">{@html tool.svg}</span>
              {:else}
                <i class="ph-light {tool.icon}"></i>
              {/if}
            </button>
          {/each}
        </div>
      {/each}
    </div>
    {#if _kind === 'writer' || _kind === 'form'}
      <button
        type="button"
        aria-pressed={$_$_phoneView === 'pages'}
        aria-label={$_($_$_phoneView === 'pages' ? 'Mobile View' : 'Page View')}
        onclick={() => _$_phoneView.update((view) => (view === 'pages' ? 'lines' : 'pages'))}
      >
        <i class="ph-light {$_$_phoneView === 'pages' ? 'ph-device-mobile' : 'ph-file-text'}"></i>
      </button>
    {/if}
    <button type="button" class="mr-hide" aria-label={$_('Hide Keyboard')} onclick={hideKeyboard}>
      <i class="ph-light ph-caret-double-down"></i>
    </button>
  </div>

  {#if $_$_phoneToolsOpen}
    <div class="mobile-ribbon-tools">
      {#await import('./Ribbon.svelte') then { default: Ribbon }}
        <Ribbon __sheet />
      {/await}
    </div>
  {/if}
</div>

<style>
  .mobile-ribbon {
    flex: none;
    border-top: 1px solid var(--color-base-300);
    background: var(--color-base-100);
    padding-bottom: env(safe-area-inset-bottom);
  }
  /* The keyboard covers the part of the screen that is not safe. */
  :global(html[data-keyboard]) .mobile-ribbon {
    padding-bottom: 0;
  }
  .mobile-ribbon-bar {
    display: flex;
    align-items: center;
    height: 48px;
    padding: 0 max(4px, env(safe-area-inset-right)) 0 max(4px, env(safe-area-inset-left));
  }
  .mobile-ribbon-bar button {
    display: grid;
    flex: none;
    place-items: center;
    width: 42px;
    height: 44px;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--color-base-content);
    font-size: 20px;
  }
  .mobile-ribbon-bar button:active,
  .mobile-ribbon-bar button.is-on {
    /* Chrome before 111 has no `color-mix`. */
    background: var(--color-base-300);
    background: color-mix(in srgb, var(--accent) 18%, transparent);
  }
  .mobile-ribbon-bar .mr-tools {
    grid-auto-flow: column;
    gap: 6px;
    width: auto;
    padding: 0 10px;
    font-size: 13px;
    font-weight: 600;
  }
  .mr-tools i {
    font-size: 20px;
  }
  .mr-scroll {
    display: flex;
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
  }
  .mr-scroll::-webkit-scrollbar {
    display: none;
  }
  .mr-group {
    display: flex;
    flex: none;
    padding: 0 3px;
    border-left: 1px solid var(--color-base-300);
  }
  .mr-svg {
    display: inline-flex;
    width: 20px;
    height: 20px;
  }
  .mr-svg :global(svg) {
    width: 100%;
    height: 100%;
    fill: currentcolor;
  }
  .mr-hide {
    display: none !important;
  }
  :global(html[data-keyboard]) .mr-hide {
    display: grid !important;
  }
  .mobile-ribbon-tools {
    height: min(46vh, 340px);
    border-top: 1px solid var(--color-base-300);
    overflow: hidden;
  }
  @media (max-height: 480px) {
    .mobile-ribbon-tools {
      height: 38vh;
    }
  }
</style>
