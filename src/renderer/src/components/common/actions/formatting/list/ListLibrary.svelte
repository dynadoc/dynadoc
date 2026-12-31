<script lang="ts">
  /** The boxes of a library of lists: "None" and the styles, four in a row. */
  import { _ } from 'svelte-i18n'
  import {
    levelLabel,
    ownNumber,
    type LevelNumber,
    type ListLevels
  } from '../../../../../extensions/tiptap/CustomListStyleExtension/listLevels'
  import type { LibraryStyle } from './listActions'
  import ListPreview from './ListPreview.svelte'

  export interface Entry {
    /** One style, or all the levels of a list. None of them: no list. */
    style?: LibraryStyle
    levels?: ListLevels
    name?: string
  }

  let {
    entries,
    title,
    active = -1,
    isLarge = false,
    onPick,
    onOpen = undefined
  }: {
    entries: Entry[]
    title: string
    active?: number
    isLarge?: boolean
    onPick: (entry: Entry, index: number) => void
    /** A double click. */
    onOpen?: () => void
  } = $props()

  const COLUMNS = 4

  function linesOf({ style, levels }: Entry): { label: string; level?: number }[] {
    if (style?.format) {
      const text = ownNumber(style.text, 0)
      return [1, 2, 3].map((value) => ({
        label: levelLabel({ ...style, text }, [{ value, format: style.format! }])
      }))
    }
    if (style) return [1, 2, 3].map(() => ({ label: style.text }))
    return (levels ?? []).slice(0, 3).map((level, at) => {
      const path = (levels ?? [])
        .slice(0, at + 1)
        .map<LevelNumber | null>((entry) =>
          entry?.number ? { value: 1, format: entry.number.format ?? 'decimal' } : null
        )
      const shown = level?.number ?? level?.bullet
      return {
        label: level?.number ? levelLabel(level.number, path) : (shown?.text ?? ''),
        level: shown?.at === 0 ? 0 : at
      }
    })
  }

  const nameOf = (entry: Entry): string => {
    if (entry.name) return $_(entry.name)
    if (!entry.style && !entry.levels) return $_('None')
    return linesOf(entry)
      .map(({ label }) => label)
      .filter((label, i, all) => all.indexOf(label) === i)
      .join(' ')
  }

  function moveFocus(event: KeyboardEvent): void {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS, ArrowDown: COLUMNS }[event.key]
    if (!step) return
    const boxes = [...(event.currentTarget as HTMLElement).children] as HTMLElement[]
    const next = boxes[boxes.indexOf(document.activeElement as HTMLElement) + step]
    if (!next) return
    event.preventDefault()
    next.focus()
  }
</script>

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div
  class="library"
  class:is-large={isLarge}
  role="listbox"
  aria-label={title}
  onkeydown={moveFocus}
>
  {#each entries as entry, i (i)}
    {@const isBullet = !!entry.style && !entry.style.format}
    <button
      type="button"
      role="option"
      class="box"
      class:is-active={active === i}
      aria-selected={active === i}
      title={nameOf(entry)}
      aria-label={nameOf(entry)}
      onclick={() => onPick(entry, i)}
      ondblclick={onOpen}
    >
      {#if !entry.style && !entry.levels}
        <span class="none">{$_('None')}</span>
      {:else if isBullet && !isLarge}
        <span class="sign">{entry.style!.text}</span>
      {:else}
        <ListPreview lines={linesOf(entry)} {isLarge} />
      {/if}
    </button>
  {/each}
</div>

<style>
  .library {
    display: grid;
    grid-template-columns: repeat(4, 70px);
    gap: 6px;
  }
  .library.is-large {
    grid-template-columns: repeat(4, 1fr);
    gap: 10px;
  }
  .box {
    display: grid;
    box-sizing: border-box;
    grid-template-columns: minmax(0, 1fr);
    place-items: center;
    width: 100%;
    height: 70px;
    margin: 0;
    padding: 6px 7px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    background: var(--color-base-100);
    color: inherit;
    font: inherit;
    cursor: default;
  }
  .is-large .box {
    height: 104px;
    padding: 10px;
  }
  .box:hover,
  .box:focus-visible {
    outline: none;
    background: var(--rb-hover);
  }
  .box.is-active {
    border-color: var(--color-primary);
    box-shadow: inset 0 0 0 1px var(--color-primary);
  }
  .none {
    font-size: 12px;
  }
  .sign {
    font-size: 24px;
    line-height: 1;
  }
</style>
