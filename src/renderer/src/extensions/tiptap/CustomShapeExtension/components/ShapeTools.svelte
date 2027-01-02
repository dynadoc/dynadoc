<script lang="ts">
  /** The tools of the selected shape, over it. */
  import { onMount } from 'svelte'
  import { _ } from 'svelte-i18n'
  import {
    _$_shapeDialog,
    _$_shapeSelection,
    _$_shapeWriting
  } from '../../../../stores/shape.store'
  import { isOpenShape } from '../paintShape'
  import { changeSelected, orderSelected, removeSelected, selectedShapes } from '../shapeActions'
  import { shapeViewOf } from '../ShapeView'
  import type { ShapeWrap } from '../shape.types'
  import { WIDTHS, WRAPS } from '../shapeChoices'

  const _shapes = $derived($_$_shapeSelection ? selectedShapes().map(({ shape }) => shape) : [])
  const _first = $derived(_shapes[_shapes.length - 1])
  const _editor = $derived($_$_shapeSelection?.editor)
  const _isOpen = $derived(_shapes.every(isOpenShape))

  let _tools = $state<HTMLElement>()
  let _place = $state<{ left: number; top: number } | null>(null)
  let _isPressed = $state(false)

  function place(): void {
    const view = _editor?.view
    if (!view || !_shapes.length || _editor?.isDestroyed) {
      _place = null
      return
    }
    const boxes = _shapes.flatMap(({ id }) => {
      const box = shapeViewOf(view, id)?.dom.querySelector('.doc-shape-inside')
      return box ? [box.getBoundingClientRect()] : []
    })
    const shell = view.dom.closest('.editor-shell')?.getBoundingClientRect()
    if (!boxes.length || !shell) {
      _place = null
      return
    }
    const top = Math.min(...boxes.map((box) => box.top))
    const bottom = Math.max(...boxes.map((box) => box.bottom))
    if (bottom < shell.top || top > shell.bottom) {
      _place = null
      return
    }
    const left = Math.min(...boxes.map((box) => box.left))
    const right = Math.max(...boxes.map((box) => box.right))
    const half = (_tools?.offsetWidth ?? 320) / 2 + 8
    // Over the handle that turns the shape, else under the shape.
    const over = top - 74
    _place = {
      left: Math.max(half, Math.min(innerWidth - half, (left + right) / 2)),
      top: over > shell.top ? over : Math.min(shell.bottom - 44, bottom + 14)
    }
  }

  $effect(() => {
    void [_shapes, _tools]
    // The shape is drawn first.
    const frame = requestAnimationFrame(place)
    return () => cancelAnimationFrame(frame)
  })

  onMount(() => {
    const down = (event: PointerEvent): void => {
      _isPressed = !_tools?.contains(event.target as Node)
    }
    const up = (): void => {
      _isPressed = false
      requestAnimationFrame(place)
    }
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
    }
  })
</script>

{#if _first && _editor?.isEditable && !$_$_shapeWriting}
  <div
    bind:this={_tools}
    class="shape-tools"
    class:is-hidden={_isPressed || !_place}
    role="toolbar"
    aria-label={$_('Shape')}
    style:left="{_place?.left ?? 0}px"
    style:top="{_place?.top ?? 0}px"
  >
    {#if !_isOpen}
      <button
        type="button"
        title={$_('Edit text')}
        aria-label={$_('Edit text')}
        disabled={_shapes.length > 1}
        onclick={() => _editor && shapeViewOf(_editor.view, _first.id)?.write()}
      >
        <i class="ph-light ph-text-t"></i>
      </button>
      <label title={$_('Fill')}>
        <i class="ph-light ph-paint-bucket"></i>
        <input
          type="color"
          aria-label={$_('Fill')}
          value={_first.fill ?? '#ffffff'}
          onchange={(event) => changeSelected({ fill: event.currentTarget.value })}
        />
      </label>
      <button
        type="button"
        title={$_('No fill')}
        aria-label={$_('No fill')}
        aria-pressed={!_first.fill}
        onclick={() => changeSelected({ fill: undefined })}
      >
        <i class="ph-light ph-prohibit"></i>
      </button>
    {/if}
    <label title={$_('Outline')}>
      <i class="ph-light ph-pencil-simple-line"></i>
      <input
        type="color"
        aria-label={$_('Outline')}
        value={_first.stroke ?? '#000000'}
        onchange={(event) => {
          const stroke = event.currentTarget.value
          changeSelected((shape) => ({ stroke, strokeWidth: shape.strokeWidth || 1 }))
        }}
      />
    </label>
    <select
      aria-label={$_('Outline width')}
      title={$_('Outline width')}
      value={_first.stroke ? (_first.strokeWidth ?? 1) : 0}
      onchange={(event) => {
        const strokeWidth = Number(event.currentTarget.value)
        changeSelected((shape) => ({ strokeWidth, stroke: shape.stroke ?? '#000000' }))
      }}
    >
      {#each WIDTHS.filter((value) => value || !_isOpen) as value (value)}
        <option {value}>{value ? `${value} px` : $_('No line')}</option>
      {/each}
    </select>
    <select
      aria-label={$_('Wrap Text')}
      title={$_('Wrap Text')}
      value={_first.wrap}
      onchange={(event) => {
        const wrap = event.currentTarget.value as ShapeWrap
        changeSelected({ wrap })
      }}
    >
      {#each WRAPS as { id, name } (id)}
        <option value={id}>{$_(name)}</option>
      {/each}
    </select>
    <button
      type="button"
      title={$_('Bring to Front')}
      aria-label={$_('Bring to Front')}
      onclick={() => orderSelected('front')}
    >
      <i class="ph-light ph-selection-foreground"></i>
    </button>
    <button
      type="button"
      title={$_('Send to Back')}
      aria-label={$_('Send to Back')}
      onclick={() => orderSelected('back')}
    >
      <i class="ph-light ph-selection-background"></i>
    </button>
    <button
      type="button"
      title={$_('Shape Options')}
      aria-label={$_('Shape Options')}
      onclick={() => _$_shapeDialog.set(true)}
    >
      <i class="ph-light ph-sliders-horizontal"></i>
    </button>
    <button
      type="button"
      title={$_('Delete')}
      aria-label={$_('Delete')}
      onclick={() => removeSelected()}
    >
      <i class="ph-light ph-trash"></i>
    </button>
  </div>
{/if}

<style>
  .shape-tools {
    position: fixed;
    z-index: 110;
    display: flex;
    gap: 2px;
    align-items: center;
    padding: 3px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--color-base-100);
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.16);
    color: var(--color-base-content);
    font-size: 12px;
    transform: translateX(-50%);
  }
  .is-hidden {
    visibility: hidden;
  }
  button,
  label {
    display: flex;
    gap: 3px;
    align-items: center;
    height: 26px;
    margin: 0;
    padding: 0 5px;
    border-radius: 5px;
    font-size: 15px;
  }
  button:hover:not(:disabled),
  label:hover {
    background: var(--hover);
  }
  button:disabled {
    opacity: 0.4;
  }
  button[aria-pressed='true'] {
    background: var(--accent-soft);
    color: var(--accent-text);
  }
  input {
    width: 20px;
    height: 16px;
    padding: 0;
    border: 0;
    background: none;
  }
  select {
    height: 26px;
    max-width: 130px;
    padding: 0 2px;
    border: 1px solid var(--line);
    border-radius: 5px;
    background: var(--color-base-100);
    color: inherit;
    font: inherit;
  }
</style>
