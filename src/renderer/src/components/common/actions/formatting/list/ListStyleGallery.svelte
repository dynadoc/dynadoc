<script lang="ts">
  /** The menus of the bullets, of the numbers and of the multilevel lists. */
  import { _ } from 'svelte-i18n'
  import {
    BULLETS,
    MAX_LEVELS,
    NUMBERS,
    TEMPLATES
  } from '../../../../../extensions/tiptap/CustomListStyleExtension/listLevels'
  import {
    autoNumbering,
    customLists
  } from '../../../../../extensions/tiptap/CustomListStyleExtension/listPreferences'
  import { _$_listDialog } from '../../../../../stores/listDialog.store'
  import DropdownRow from '../../../dropdown/DropdownRow.svelte'
  import type { DropdownItem } from '../../../dropdown/types'
  import { executeEditorCommand } from '../commands/GenericFormatingEditorCommands.svelte'
  import { isCurrent, listContext, pickLevels, pickStyle } from './listActions'
  import ListLibrary, { type Entry } from './ListLibrary.svelte'

  let {
    __kind,
    __closeContextMenu = () => {}
  }: { __kind: 'bullet' | 'number' | 'multilevel'; __closeContextMenu?: () => void } = $props()

  const context = listContext()

  const bullets: Entry[] = [{}, ...BULLETS.map((text) => ({ style: { text } }))]
  const numbers: Entry[] = [{}, ...NUMBERS.map((style) => ({ style }))]
  const templates: (Entry & { kind?: 'orderedList' | 'bulletList' })[] = [{}, ...TEMPLATES]

  const activeIn = (kind: 'orderedList' | 'bulletList', entries: Entry[]): number =>
    entries.findIndex(({ style }) => !!style && isCurrent(context, kind, style))

  const activeLevels = (entries: Entry[]): number => {
    const used = JSON.stringify(context.item?.root.attrs.levels ?? null)
    return entries.findIndex(({ levels }) => !!levels && JSON.stringify(levels) === used)
  }

  const changeLevel: DropdownItem = {
    __label: 'Change List Level',
    __icon: '<i class="ph-light ph-list-dashes"></i>',
    __disabled: !context.kind,
    __tooltip: 'Put the cursor in a list first',
    __children: Array.from({ length: MAX_LEVELS }, (_value, level) => ({
      __label: `<span style="padding-inline-start:${level * 10}px">${$_('Level {number}', {
        values: { number: level + 1 }
      })}</span>`,
      __active: context.level === level,
      __onClick: () => executeEditorCommand('setListLevel', level)
    }))
  }

  const more = (label: string, view: 'bullets' | 'numbers' | 'outline'): DropdownItem => ({
    __label: label,
    __icon: '<i class="ph-light ph-dots-three"></i>',
    __onClick: () => _$_listDialog.set(view)
  })

  const autoRow: DropdownItem = $derived({
    __label: 'Automatic Numbering While Typing',
    __icon: `<i class="ph-light ${$autoNumbering ? 'ph-check-square' : 'ph-square'}"></i>`,
    __onClick: () => autoNumbering.update((isOn) => !isOn)
  })

  function done(run: () => void): void {
    __closeContextMenu()
    run()
  }
</script>

{#snippet levels()}
  <div class="menu-head">{$_('Multilevel List')}</div>
  <div class="boxes">
    <ListLibrary
      entries={templates}
      title={$_('Multilevel List')}
      active={activeLevels(templates)}
      onPick={(_entry, i) =>
        done(() => {
          const { kind, levels } = templates[i]
          if (kind && levels) pickLevels(kind, levels)
          else executeEditorCommand('removeList')
        })}
    />
  </div>
  {#if $customLists.length}
    <div class="menu-head">{$_('Custom List')}</div>
    <div class="boxes">
      <ListLibrary
        entries={$customLists}
        title={$_('Custom List')}
        active={activeLevels($customLists)}
        onPick={(_entry, i) => done(() => pickLevels($customLists[i].kind, $customLists[i].levels))}
      />
    </div>
  {/if}
{/snippet}

<div class="menu-panel gallery" data-role="list-gallery" data-kind={__kind}>
  {#if __kind === 'bullet'}
    <div class="menu-head">{$_('Bullet Library')}</div>
    <div class="boxes">
      <ListLibrary
        entries={bullets}
        title={$_('Bullet Library')}
        active={activeIn('bulletList', bullets)}
        onPick={({ style }) => done(() => pickStyle('bulletList', style ?? null))}
      />
    </div>
    <div class="menu-line"></div>
    <DropdownRow item={changeLevel} onSelection={__closeContextMenu} />
    <DropdownRow item={more('More Bullets...', 'bullets')} onSelection={__closeContextMenu} />
  {:else}
    {#if __kind === 'number'}
      <div class="menu-head">{$_('Numbering Library')}</div>
      <div class="boxes">
        <ListLibrary
          entries={numbers}
          title={$_('Numbering Library')}
          active={activeIn('orderedList', numbers)}
          onPick={({ style }) => done(() => pickStyle('orderedList', style ?? null))}
        />
      </div>
    {:else}
      {@render levels()}
    {/if}
    <div class="menu-line"></div>
    <DropdownRow item={changeLevel} onSelection={__closeContextMenu} />
    <DropdownRow
      item={more('More Numbering...', __kind === 'number' ? 'numbers' : 'outline')}
      onSelection={__closeContextMenu}
    />
    <div class="menu-line"></div>
    <DropdownRow item={autoRow} />
  {/if}
</div>

<style>
  .gallery {
    max-height: min(620px, calc(100vh - 40px));
    padding: 4px;
    overflow-y: auto;
  }
  .boxes {
    padding: 3px 8px 8px;
  }
</style>
