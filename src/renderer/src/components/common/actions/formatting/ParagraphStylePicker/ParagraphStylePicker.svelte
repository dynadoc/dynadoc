<!--
 Copyright (C) 2024 Dashmake Inc.

 This file is part of DDoc Office.

 DDoc Office is free software: you can redistribute it and/or modify
 it under the terms of the GNU General Public License as published by
 the Free Software Foundation, either version 3 of the License, or
 (at your option) any later version.

 DDoc Office is distributed in the hope that it will be useful,
 but WITHOUT ANY WARRANTY; without even the implied warranty of
 MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 GNU General Public License for more details.

 You should have received a copy of the GNU General Public License
 along with DDoc Office.  If not, see <https://www.gnu.org/licenses/>.
-->

<script lang="ts">
  import type { Editor } from '@tiptap/core'
  import { onMount } from 'svelte'
  import { _ } from 'svelte-i18n'
  import { _$_wysiwygEditorsList } from '../../../../../stores/editor.store'
  import ContextMenu from '../../../contextMenu/ContextMenu.svelte'
  import { GenericFormatingEditorCommands as commands } from '../index'

  type StyleId =
    'normal' | 'noSpacing' | 'heading1' | 'heading2' | 'heading3' | 'title' | 'subtitle' | 'quote'

  /** The styles, in the order of the gallery. */
  const STYLES: { id: StyleId; label: string; apply: () => void }[] = [
    {
      id: 'normal',
      label: 'Normal',
      apply: () => {
        commands.paragraph()
        commands.setLineSpacing(1.15)
      }
    },
    { id: 'heading1', label: 'Heading 1', apply: () => commands.heading(1) },
    { id: 'heading2', label: 'Heading 2', apply: () => commands.heading(2) },
    { id: 'heading3', label: 'Heading 3', apply: () => commands.heading(3) },
    {
      id: 'title',
      label: 'Title',
      apply: () => {
        commands.heading(1)
        commands.alignCenter()
      }
    },
    {
      id: 'subtitle',
      label: 'Subtitle',
      apply: () => {
        commands.heading(2)
        commands.alignCenter()
      }
    },
    { id: 'quote', label: 'Quote', apply: () => commands.blockquote() },
    {
      id: 'noSpacing',
      label: 'No Spacing',
      apply: () => {
        commands.paragraph()
        commands.setLineSpacing(1)
        commands.removeSpaceAfter()
      }
    }
  ]
  const SHOWN = 4

  let _editor = $state.raw<Editor | null>(null)
  let _current = $state<StyleId>('normal')
  let _first = $state(0)
  let _menu = $state<ContextMenu>()

  const _shown = $derived(STYLES.slice(_first, _first + SHOWN))

  function styleOf(editor: Editor): StyleId {
    const isCentered = editor.isActive({ textAlign: 'center' })
    if (editor.isActive('heading', { level: 1 })) return isCentered ? 'title' : 'heading1'
    if (editor.isActive('heading', { level: 2 })) return isCentered ? 'subtitle' : 'heading2'
    if (editor.isActive('heading', { level: 3 })) return 'heading3'
    if (editor.isActive('blockquote')) return 'quote'
    return Number(editor.getAttributes('paragraph')?.lineSpacing) === 1 ? 'noSpacing' : 'normal'
  }

  onMount(() => {
    let release = (): void => {}
    const stop = _$_wysiwygEditorsList.getActive().subscribe((entry) => {
      const editor = (entry?.editor as Editor | undefined) ?? null
      if (editor === _editor) return
      release()
      _editor = editor
      if (!editor) return
      const sync = (): void => {
        const next = styleOf(editor)
        if (next === _current) return
        _current = next
        // The style of the text is in view, as in Word.
        const index = STYLES.findIndex(({ id }) => id === next)
        if (index < _first || index >= _first + SHOWN) _first = Math.floor(index / SHOWN) * SHOWN
      }
      sync()
      editor.on('transaction', sync)
      release = () => editor.off('transaction', sync)
    })
    return () => {
      stop()
      release()
    }
  })
</script>

{#snippet sample(style: (typeof STYLES)[number], run: () => void)}
  <button
    type="button"
    class="sample"
    class:on={_editor && _current === style.id}
    disabled={!_editor}
    title={$_(style.label)}
    onclick={run}
  >
    <span class="text {style.id}">AaBbCc</span>
    <span class="name">{$_(style.label)}</span>
  </button>
{/snippet}

<div class="gallery" role="toolbar" aria-label={$_('Styles')}>
  {#each _shown as style (style.id)}{@render sample(style, style.apply)}{/each}
  <div class="arrows">
    <button
      type="button"
      aria-label={$_('Previous styles')}
      disabled={_first === 0}
      onclick={() => (_first -= SHOWN)}
    >
      <i class="ph-bold ph-caret-up"></i>
    </button>
    <button
      type="button"
      aria-label={$_('Next styles')}
      disabled={_first + SHOWN >= STYLES.length}
      onclick={() => (_first += SHOWN)}
    >
      <i class="ph-bold ph-caret-down"></i>
    </button>
    <ContextMenu bind:this={_menu} __placement="bottom-end" __disabled={!_editor}>
      <button type="button" aria-label={$_('More styles')} disabled={!_editor}>
        <i class="ph-bold ph-caret-double-down"></i>
      </button>
      <svelte:fragment slot="content">
        <div class="menu-panel all">
          <div class="grid">
            {#each STYLES as style (style.id)}
              {@render sample(style, () => {
                _menu?.close()
                style.apply()
              })}
            {/each}
          </div>
          <div class="menu-line"></div>
          <button
            type="button"
            class="menu-row"
            onclick={() => {
              _menu?.close()
              commands.clearFormatting()
            }}
          >
            <span class="menu-icon"><i class="ph-light ph-eraser"></i></span>
            <span class="menu-text">{$_('Clear Formatting')}</span>
          </button>
        </div>
      </svelte:fragment>
    </ContextMenu>
  </div>
</div>

<style>
  .gallery {
    display: flex;
    height: 54px;
    padding: 1px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    background: var(--color-base-100);
  }
  .sample {
    display: flex;
    flex-direction: column;
    gap: 3px;
    align-items: center;
    justify-content: flex-end;
    box-sizing: border-box;
    width: 78px;
    height: 50px;
    padding: 3px 4px 4px;
    overflow: hidden;
    border: 1px solid transparent;
    border-radius: 3px;
    background: none;
    color: var(--color-base-content);
    cursor: default;
  }
  .sample:hover:enabled {
    background: var(--rb-hover);
  }
  .sample.on {
    border-color: var(--color-primary);
  }
  .sample:disabled {
    opacity: 0.4;
  }
  .text {
    display: grid;
    flex: 1;
    place-items: center;
    font-size: 14px;
    line-height: 1;
    white-space: nowrap;
  }
  .heading1,
  .title {
    font-size: 16px;
    font-weight: 700;
  }
  .heading2 {
    font-size: 15px;
    font-weight: 700;
  }
  .heading3 {
    font-size: 14px;
    font-weight: 700;
  }
  .title {
    letter-spacing: -0.03em;
  }
  .subtitle {
    font-size: 15px;
    opacity: 0.7;
  }
  .quote {
    font-style: italic;
  }
  .name {
    max-width: 100%;
    overflow: hidden;
    font-size: 11px;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .arrows {
    display: grid;
    grid-template-rows: repeat(3, 1fr);
    width: 16px;
    margin-left: 1px;
    border-left: 1px solid var(--rb-line);
  }
  .arrows > :global(span) {
    display: grid;
  }
  .arrows button {
    display: grid;
    place-items: center;
    width: 100%;
    padding: 0;
    border: 0;
    background: none;
    color: var(--color-base-content);
    font-size: 8px;
  }
  .arrows button:hover:enabled {
    background: var(--rb-hover);
  }
  .arrows button:disabled {
    opacity: 0.35;
  }
  .all {
    padding: 6px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(4, auto);
    gap: 2px;
  }
</style>
