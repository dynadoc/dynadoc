<script lang="ts">
  import { onMount } from 'svelte'
  import { _$_wysiwygEditorsList } from '../../../stores/editor.store'
  import DropdownRow from './DropdownRow.svelte'
  import type { DropdownItem } from './types'

  let {
    __items = [],
    __width = '',
    __header = '',
    __onSelection = undefined,
    __closeContextMenu = undefined
  }: {
    __items: DropdownItem[]
    __width?: string
    __header?: string
    __onSelection?: () => void
    __closeContextMenu?: () => void
  } = $props()

  let _tick = $state(0)
  const _hasIcons = $derived(__items.some((item) => item.__icon))

  onMount(() => {
    const editor = _$_wysiwygEditorsList.getActiveEntry?.()?.editor
    const changed = (): void => void (_tick += 1)
    editor?.on?.('selectionUpdate', changed)
    editor?.on?.('blur', changed)
    return () => {
      editor?.off?.('selectionUpdate', changed)
      editor?.off?.('blur', changed)
    }
  })

  function done(): void {
    __onSelection?.()
    __closeContextMenu?.()
  }
</script>

<div class="menu-panel menu-list {__width}">
  {#if __header}<div class="menu-head">{__header}</div>{/if}
  {#each __items as item}
    <DropdownRow {item} hasIcons={_hasIcons} tick={_tick} onSelection={done} />
  {/each}
</div>
