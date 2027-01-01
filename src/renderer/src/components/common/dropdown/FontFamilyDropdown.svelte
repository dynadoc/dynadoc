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
  import { onMount, tick } from 'svelte'
  import { _ } from 'svelte-i18n'
  import ContextMenu from '../contextMenu/ContextMenu.svelte'
  import {
    ensureFontPickerSync,
    fontPickerState,
    recentFonts,
    setFontPickerFromUi
  } from '../../../stores/fontPicker.store'
  import { areFontsListed, loadSystemFonts, systemFonts } from '../../../stores/systemFonts.store'

  let {
    __selectedFont = $bindable('Arial'),
    __selectedSize = $bindable(12),
    __onFontSizeChanged = undefined,
    __onFontFamilyChanged = undefined,
    __onFontHoverPreview = undefined,
    __onCancel = undefined
  }: {
    __selectedFont?: string
    __selectedSize?: number
    __onFontSizeChanged?: (size: number) => void
    __onFontFamilyChanged?: (font: string) => void
    __onFontHoverPreview?: (font: string) => void
    /** Left without a choice: the text takes the keyboard back. */
    __onCancel?: () => void
  } = $props()

  type Row = { font: string; isRecent?: boolean } | { title: string }

  const SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 60, 72, 96]
  const ROW = 28
  const LIST = 336
  /** Rows drawn above and below what is seen. */
  const SPARE = 3

  let _fontMenu = $state<ContextMenu>()
  let _sizeMenu = $state<ContextMenu>()
  let _isFontOpen = $state(false)
  let _isSizeOpen = $state(false)
  let _input = $state<HTMLInputElement>()
  let _list = $state<HTMLElement>()
  let _text = $state('')
  let _isSearching = $state(false)
  let _scroll = $state(0)
  let _pointed = $state(-1)

  const _rows = $derived.by<Row[]>(() => {
    const wanted = _isSearching ? _text.trim().toLowerCase() : ''
    if (wanted) {
      const found = $systemFonts.filter((font) => font.toLowerCase().includes(wanted))
      // What starts with the text is what is being typed.
      const starts = (font: string): number => (font.toLowerCase().startsWith(wanted) ? 0 : 1)
      return found.sort((a, b) => starts(a) - starts(b)).map((font) => ({ font }))
    }
    const all = $systemFonts.map((font) => ({ font }))
    if ($recentFonts.length === 0) return all
    return [
      { title: 'Recently used fonts' },
      ...$recentFonts.map((font) => ({ font, isRecent: true })),
      { title: 'All fonts' },
      ...all
    ]
  })
  // Drawing a name in its font loads the font. With hundreds of them, only the
  // ones on screen are drawn.
  const _first = $derived(Math.max(0, Math.floor(_scroll / ROW) - SPARE))
  const _drawn = $derived(_rows.slice(_first, _first + Math.ceil(LIST / ROW) + SPARE * 2))

  onMount(() => {
    ensureFontPickerSync()
  })

  $effect(() => {
    const { fontFamily, fontSize } = $fontPickerState
    // What is being typed is not replaced.
    if (!_isFontOpen) {
      __selectedFont = fontFamily
      _text = fontFamily
    }
    if (!_isSizeOpen) __selectedSize = fontSize
  })

  const css = (font: string): string => `"${font.replace(/["\\]/g, '')}", system-ui, sans-serif`

  async function openFonts(): Promise<void> {
    if (_isFontOpen) return
    void loadSystemFonts()
    _isSearching = false
    _pointed = -1
    _fontMenu?.show()
    _input?.select()
    await tick()
    const current = _rows.findIndex(
      (row) => 'font' in row && !row.isRecent && row.font === __selectedFont
    )
    _scroll = $recentFonts.length > 0 ? 0 : Math.max(0, (current - 4) * ROW)
    _list?.scrollTo({ top: _scroll })
  }

  function closeFonts(): void {
    _fontMenu?.close()
    _isSearching = false
    _text = __selectedFont
  }

  function pickFont(font: string): void {
    __selectedFont = font
    setFontPickerFromUi({ fontFamily: font })
    recentFonts.add(font)
    closeFonts()
    _input?.blur()
    __onFontFamilyChanged?.(font)
  }

  function movePointed(by: number): void {
    let next = _pointed
    do next += by
    while (_rows[next] && 'title' in _rows[next])
    if (!_rows[next]) return
    _pointed = next
    const top = next * ROW
    if (!_list) return
    if (top < _list.scrollTop) _list.scrollTop = top
    else if (top + ROW > _list.scrollTop + LIST) _list.scrollTop = top + ROW - LIST
  }

  function onFontKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!_isFontOpen) void openFonts()
      movePointed(event.key === 'ArrowDown' ? 1 : -1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const row = _rows[_pointed] ?? _rows.find((other) => 'font' in other)
      if (_isSearching || _pointed >= 0) {
        if (row && 'font' in row) pickFont(row.font)
        else if (_text.trim()) pickFont(_text.trim())
      }
    } else if (event.key === 'Escape') {
      event.stopPropagation()
      closeFonts()
      _input?.blur()
      __onCancel?.()
    }
  }

  function pickSize(size: number): void {
    if (!Number.isFinite(size) || size <= 0) return
    __selectedSize = size
    setFontPickerFromUi({ fontSize: size })
    _sizeMenu?.close()
    __onFontSizeChanged?.(size)
  }
</script>

<div class="theme-font-toolbar">
  <ContextMenu bind:this={_fontMenu} bind:isOpen={_isFontOpen} __trigger="manual">
    <div class="box font" class:open={_isFontOpen}>
      <input
        bind:this={_input}
        type="text"
        role="combobox"
        aria-expanded={_isFontOpen}
        aria-controls="font-list"
        aria-label={$_('Font')}
        title={$_('Font')}
        spellcheck="false"
        bind:value={_text}
        onfocus={openFonts}
        oninput={() => {
          _isSearching = true
          _pointed = -1
          _scroll = 0
          _list?.scrollTo({ top: 0 })
          if (!_isFontOpen) _fontMenu?.show()
        }}
        onkeydown={onFontKey}
        onblur={() => setTimeout(() => _isFontOpen || (_text = __selectedFont), 150)}
      />
      <button
        type="button"
        tabindex="-1"
        aria-label={$_('Show the fonts')}
        onmousedown={(event) => {
          event.preventDefault()
          if (_isFontOpen) closeFonts()
          else if (document.activeElement === _input) void openFonts()
          else _input?.focus()
        }}
      >
        <i class="ph-bold ph-caret-down"></i>
      </button>
    </div>
    <svelte:fragment slot="content">
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="menu-panel fonts" onmousedown={(event) => event.preventDefault()}>
        {#if _rows.length === 0}
          <p>{$_($areFontsListed ? 'No matches found' : 'Loading the fonts...')}</p>
        {:else}
          <div
            bind:this={_list}
            id="font-list"
            class="scroll"
            role="listbox"
            aria-label={$_('Font')}
            onscroll={(event) => (_scroll = event.currentTarget.scrollTop)}
          >
            <div class="all" style:height="{_rows.length * ROW}px">
              <div style:transform="translateY({_first * ROW}px)">
                {#each _drawn as row, i (_first + i)}
                  {#if 'title' in row}
                    <div class="title">{$_(row.title)}</div>
                  {:else}
                    <button
                      type="button"
                      class="menu-row"
                      class:is-open={_first + i === _pointed}
                      class:is-active={row.font === __selectedFont}
                      role="option"
                      aria-selected={row.font === __selectedFont}
                      title={row.font}
                      style:font-family={css(row.font)}
                      onmouseenter={() => __onFontHoverPreview?.(row.font)}
                      onclick={() => pickFont(row.font)}
                    >
                      {row.font}
                    </button>
                  {/if}
                {/each}
              </div>
            </div>
          </div>
        {/if}
      </div>
    </svelte:fragment>
  </ContextMenu>

  <ContextMenu bind:this={_sizeMenu} bind:isOpen={_isSizeOpen} __trigger="manual">
    <div class="box size" class:open={_isSizeOpen}>
      <input
        type="text"
        inputmode="decimal"
        aria-label={$_('Font size')}
        title={$_('Font size')}
        value={__selectedSize}
        onfocus={(event) => event.currentTarget.select()}
        onchange={(event) => {
          pickSize(parseFloat(event.currentTarget.value.replace(',', '.')))
          event.currentTarget.value = String(__selectedSize)
        }}
        onkeydown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
          else if (event.key === 'ArrowUp') pickSize(Number(__selectedSize) + 1)
          else if (event.key === 'ArrowDown') pickSize(Number(__selectedSize) - 1)
          else return
          event.preventDefault()
        }}
      />
      <button
        type="button"
        tabindex="-1"
        aria-label={$_('Show the sizes')}
        onmousedown={(event) => event.preventDefault()}
        onclick={() => (_isSizeOpen ? _sizeMenu?.close() : _sizeMenu?.show())}
      >
        <i class="ph-bold ph-caret-down"></i>
      </button>
    </div>
    <svelte:fragment slot="content">
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="menu-panel sizes" onmousedown={(event) => event.preventDefault()}>
        {#each SIZES as size (size)}
          <button
            type="button"
            class="menu-row"
            class:is-active={size === Number(__selectedSize)}
            onclick={() => pickSize(size)}
          >
            {size}
          </button>
        {/each}
      </div>
    </svelte:fragment>
  </ContextMenu>
</div>

<style>
  .theme-font-toolbar {
    display: flex;
    gap: 4px;
    margin-right: 3px;
  }
  .box {
    display: flex;
    box-sizing: border-box;
    height: 24px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    background: var(--color-base-100);
    color: var(--color-base-content);
  }
  .box:hover {
    border-color: color-mix(in srgb, var(--color-base-content) 32%, transparent);
  }
  .box:focus-within,
  .open {
    border-color: var(--color-primary);
  }
  .font {
    width: 138px;
  }
  .size {
    width: 58px;
  }
  .box input {
    flex: 1;
    width: 0;
    min-width: 0;
    padding: 0 0 0 7px;
    border: 0;
    outline: none !important;
    box-shadow: none !important;
    background: none;
    color: inherit;
    font: 12px var(--brand-font-sans);
    text-overflow: ellipsis;
  }
  .box button {
    display: grid;
    flex: none;
    place-items: center;
    width: 17px;
    padding: 0;
    border: 0;
    border-radius: 0 3px 3px 0;
    background: none;
    color: inherit;
  }
  .box button:hover {
    background: var(--rb-hover);
  }
  .box i {
    font-size: 9px;
    opacity: 0.65;
  }
  .fonts {
    width: 264px;
    padding: 4px 0 4px 4px;
  }
  .fonts p {
    margin: 0;
    padding: 14px;
    opacity: 0.6;
    text-align: center;
  }
  .scroll {
    max-height: 336px;
    overflow-y: auto;
  }
  .all {
    overflow: hidden;
  }
  .title,
  .fonts .menu-row {
    box-sizing: border-box;
    height: 28px;
  }
  .title {
    padding: 9px 8px 0;
    font-size: 11.5px;
    opacity: 0.6;
  }
  .fonts .menu-row {
    display: block;
    overflow: hidden;
    padding: 0 8px;
    font-size: 14px;
    line-height: 28px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sizes {
    width: 66px;
    max-height: 344px;
    overflow-y: auto;
    padding: 4px;
  }
  .sizes .menu-row {
    min-height: 24px;
    padding: 0 8px;
  }
</style>
