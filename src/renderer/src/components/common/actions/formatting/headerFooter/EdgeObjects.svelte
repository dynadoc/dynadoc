<script lang="ts">
  /**
   * The shapes, text boxes and pictures of the header or footer that is being
   * changed: moved, resized, turned and written in, anywhere on the page.
   */
  import type { Editor } from '@tiptap/core'
  import { _ } from 'svelte-i18n'
  import {
    fillObject,
    placeObject
  } from '../../../../../extensions/tiptap/CustomPaginationExtension/edgeDrawing'
  import { shapeOf } from '../../../../../extensions/tiptap/CustomPaginationExtension/edgeShapes'
  import type { EdgeObject } from '../../../../../extensions/tiptap/CustomPaginationExtension/headersFooters'
  import { _$_edgeObject, _$_edgeTextEditor } from '../../../../../stores/headersFooters.store'
  import { createTextEditor, startWriting, syncText } from './edgeTextEditor'
  import { changeObject, duplicateObject, removeObject } from './headerFooterActions'

  let {
    editor,
    objects,
    width,
    height,
    margins,
    onPaint
  }: {
    editor: Editor
    objects: EdgeObject[]
    width: number
    height: number
    /** Left and right, that objects stick to. */
    margins: [number, number]
    /** A text was drawn: its page numbers have to be written. */
    onPaint: () => void
  } = $props()

  /** Where a handle pulls: to the left (-1) or right (1), up (-1) or down (1). */
  const HANDLES: [number, number, string][] = [
    [-1, -1, 'nwse'],
    [0, -1, 'ns'],
    [1, -1, 'nesw'],
    [1, 0, 'ew'],
    [1, 1, 'nwse'],
    [0, 1, 'ns'],
    [-1, 1, 'nesw'],
    [-1, 0, 'ew']
  ]
  const SNAP = 5
  const LEAST = 8

  /** The object as it is while it is dragged. It is changed once, at the end. */
  let _draft = $state.raw<EdgeObject | null>(null)
  let _guides = $state.raw<{ x?: number; y?: number }>({})
  let _writing = $state<string | null>(null)

  const shown = (object: EdgeObject): EdgeObject => (_draft?.id === object.id ? _draft : object)

  function box(node: HTMLElement, object: EdgeObject): { update: (object: EdgeObject) => void } {
    let last: EdgeObject | null = null
    const update = (next: EdgeObject): void => {
      if (next === last) return
      placeObject(node.parentElement!, next)
      const isMoved = last && { ...next, x: last.x, y: last.y, angle: last.angle }
      if (!last || JSON.stringify(isMoved) !== JSON.stringify(last)) {
        fillObject(node, next, editor.schema)
        onPaint()
      }
      last = next
    }
    update(object)
    return { update }
  }

  /** Follows the pointer until it is up. Escape gives back what was there. */
  function drag(
    event: PointerEvent,
    object: EdgeObject,
    move: (dx: number, dy: number, event: PointerEvent) => EdgeObject
  ): void {
    if (event.button) return
    event.preventDefault()
    event.stopPropagation()
    const layer = (event.currentTarget as HTMLElement).closest<HTMLElement>('.objects')!
    const scale = layer.getBoundingClientRect().width / layer.offsetWidth || 1
    const [x, y] = [event.clientX, event.clientY]
    const onMove = (next: PointerEvent): void => {
      const [dx, dy] = [(next.clientX - x) / scale, (next.clientY - y) / scale]
      if (!_draft && Math.hypot(dx, dy) < 3) return
      _draft = move(dx, dy, next)
    }
    const end = (keep: boolean): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      const next = _draft
      _guides = {}
      if (keep && next) changeObject(object.id, next)
      _draft = null
    }
    const onUp = (): void => end(true)
    const onCancel = (): void => end(false)
    const onKey = (next: KeyboardEvent): void => {
      if (next.key !== 'Escape') return
      next.preventDefault()
      next.stopImmediatePropagation()
      end(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
  }

  /** The nearest place where a side or the middle of an object meets a line. */
  function stick(start: number, size: number, lines: number[]): [number, number | undefined] {
    let best: [number, number | undefined] = [start, undefined]
    let least = SNAP
    for (const line of lines) {
      for (const part of [0, size / 2, size]) {
        const far = Math.abs(start + part - line)
        if (far >= least) continue
        least = far
        best = [line - part, line]
      }
    }
    return best
  }

  function onPointerdown(event: PointerEvent, object: EdgeObject): void {
    if (_writing === object.id) return
    stopWriting()
    _$_edgeObject.set(object.id)
    ;(event.currentTarget as HTMLElement).focus({ preventScroll: true })
    drag(event, object, (dx, dy, { altKey, shiftKey }) => {
      if (shiftKey) [dx, dy] = Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy]
      let [x, y] = [object.x + dx, object.y + dy]
      _guides = {}
      if (!altKey) {
        const across = stick(x, object.width, [0, margins[0], width / 2, width - margins[1], width])
        const down = stick(y, object.height, [0, height / 2, height])
        ;[x, y] = [across[0], down[0]]
        _guides = { x: across[1], y: down[1] }
      }
      return { ...object, x: Math.round(x), y: Math.round(y) }
    })
  }

  function resize(event: PointerEvent, object: EdgeObject, [h, v]: [number, number]): void {
    const turn = ((object.angle ?? 0) * Math.PI) / 180
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    drag(event, object, (dx, dy, { shiftKey }) => {
      // Along the sides of the object, which may be turned.
      const [along, across] = [dx * cos + dy * sin, dy * cos - dx * sin]
      let w = Math.max(LEAST, object.width + h * along)
      let hh = Math.max(shapeOf(object.shape).isOpen ? 2 : LEAST, object.height + v * across)
      // A picture keeps its proportions, anything else does with Shift.
      if (h && v && shiftKey !== !!object.picture) {
        const ratio = Math.max(w / object.width, hh / object.height)
        ;[w, hh] = [object.width * ratio, object.height * ratio]
      }
      // The side that is not pulled stays where it is.
      const [mx, my] = [(h * (w - object.width)) / 2, (v * (hh - object.height)) / 2]
      const [cx, cy] = [
        object.x + object.width / 2 + mx * cos - my * sin,
        object.y + object.height / 2 + mx * sin + my * cos
      ]
      return {
        ...object,
        x: Math.round(cx - w / 2),
        y: Math.round(cy - hh / 2),
        width: Math.round(w),
        height: Math.round(hh)
      }
    })
  }

  function rotate(event: PointerEvent, object: EdgeObject): void {
    const box = (event.currentTarget as HTMLElement).parentElement!.getBoundingClientRect()
    const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2]
    drag(event, object, (_dx, _dy, { clientX, clientY, shiftKey }) => {
      let angle = (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI + 90
      const step = shiftKey ? 15 : 90
      const near = Math.round(angle / step) * step
      if (shiftKey || Math.abs(angle - near) < 3) angle = near
      return { ...object, angle: Math.round((angle + 360) % 360) }
    })
  }

  // ── Writing in a shape ──

  function write(object: EdgeObject): void {
    if (shapeOf(object.shape).isOpen) return
    _$_edgeObject.set(object.id)
    _writing = object.id
  }

  function stopWriting(): void {
    if (!_writing) return
    _writing = null
    _$_edgeTextEditor.set(null)
  }

  function words(node: HTMLElement, object: EdgeObject): object {
    const { id } = object
    const text = createTextEditor(
      editor,
      node,
      object.text ?? {
        type: 'doc',
        content: [{ type: 'paragraph', attrs: { textAlign: 'center' } }]
      },
      (content) => changeObject(id, { text: content }, 'text')
    )
    _$_edgeTextEditor.set(text)
    startWriting(text)
    return {
      update: (next: EdgeObject) => next.text && syncText(text, next.text),
      destroy: () => text.destroy()
    }
  }

  function onKeydown(event: KeyboardEvent, object: EdgeObject): void {
    if (_writing) {
      if (event.key !== 'Escape') return
      stopWriting()
      ;(event.currentTarget as HTMLElement).focus({ preventScroll: true })
    } else if (event.key === 'Delete' || event.key === 'Backspace') removeObject(object.id)
    else if (event.key === 'Enter' || event.key === 'F2') write(object)
    else if (event.key === 'Escape') {
      // Once nothing is selected, it closes the header.
      if (!$_$_edgeObject) return
      _$_edgeObject.set(null)
    } else if ((event.metaKey || event.ctrlKey) && /^[dzy]$/i.test(event.key)) {
      if (/d/i.test(event.key)) duplicateObject(object)
      else if (/y/i.test(event.key) || event.shiftKey) editor.commands.redo()
      else editor.commands.undo()
    } else {
      const step = event.shiftKey ? 10 : 1
      const move = {
        ArrowLeft: { x: object.x - step },
        ArrowRight: { x: object.x + step },
        ArrowUp: { y: object.y - step },
        ArrowDown: { y: object.y + step }
      }[event.key]
      if (!move) return
      changeObject(object.id, move, 'move')
    }
    event.preventDefault()
    event.stopPropagation()
  }

  $effect(() => {
    if ($_$_edgeObject !== _writing) stopWriting()
  })

  /** Width, color: what an object can have, over it. */
  const WIDTHS = [0, 0.5, 1, 1.5, 2.25, 3, 4.5, 6]
</script>

<div class="objects" style:width="{width}px" style:height="{height}px">
  {#each objects as object (object.id)}
    {@const isSelected = $_$_edgeObject === object.id}
    {@const isLine = shapeOf(object.shape).isOpen}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      class="edge-object"
      class:is-selected={isSelected}
      class:is-writing={_writing === object.id}
      role="group"
      aria-label={$_(
        object.picture ? 'Picture' : object.text ? 'Text Box' : shapeOf(object.shape).name
      )}
      tabindex="0"
      data-object={object.id}
      onpointerdown={(event) => onPointerdown(event, object)}
      ondblclick={(event) => {
        event.stopPropagation()
        write(object)
      }}
      onkeydown={(event) => onKeydown(event, object)}
    >
      <div class="inside" use:box={shown(object)}></div>
      {#if _writing === object.id}
        <div class="edge-words is-live" use:words={object}></div>
      {/if}
      {#if isSelected}
        <div class="frame"></div>
        {#each HANDLES.filter(([, v]) => !isLine || !v) as [h, v, cursor] (`${h}${v}`)}
          <span
            class="handle"
            data-handle="{h},{v}"
            style:left="{(h + 1) * 50}%"
            style:top="{(v + 1) * 50}%"
            style:cursor="{cursor}-resize"
            role="presentation"
            onpointerdown={(event) => resize(event, object, [h, v])}
          ></span>
        {/each}
        <span
          class="handle turn"
          role="presentation"
          title={$_('Rotate')}
          onpointerdown={(event) => rotate(event, object)}
        ></span>
      {/if}
    </div>
    {#if isSelected && !_draft}
      <div
        class="tools"
        class:is-below={object.y < 64}
        role="toolbar"
        aria-label={$_('Shape')}
        style:left="{object.x + object.width / 2}px"
        style:top="{object.y < 64 ? object.y + object.height + 10 : object.y - 26}px"
      >
        {#if !isLine && !object.picture}
          <label title={$_('Fill')}>
            <i class="ph-light ph-paint-bucket"></i>
            <input
              type="color"
              aria-label={$_('Fill')}
              value={object.fill ?? '#ffffff'}
              onchange={(event) => changeObject(object.id, { fill: event.currentTarget.value })}
            />
          </label>
          <button
            type="button"
            title={$_('No fill')}
            aria-label={$_('No fill')}
            aria-pressed={!object.fill}
            onclick={() => changeObject(object.id, { fill: undefined })}
          >
            <i class="ph-light ph-prohibit"></i>
          </button>
        {/if}
        <label title={$_('Outline')}>
          <i class="ph-light ph-pencil-simple-line"></i>
          <input
            type="color"
            aria-label={$_('Outline')}
            value={object.stroke ?? '#000000'}
            onchange={(event) =>
              changeObject(object.id, {
                stroke: event.currentTarget.value,
                strokeWidth: object.strokeWidth || 1
              })}
          />
        </label>
        <select
          aria-label={$_('Outline width')}
          title={$_('Outline width')}
          value={object.stroke ? (object.strokeWidth ?? 1) : 0}
          onchange={(event) => {
            const strokeWidth = Number(event.currentTarget.value)
            changeObject(object.id, {
              strokeWidth,
              stroke: strokeWidth ? (object.stroke ?? '#000000') : undefined
            })
          }}
        >
          {#each WIDTHS.filter((value) => value || !isLine) as value (value)}
            <option {value}>{value ? `${value} px` : $_('No line')}</option>
          {/each}
        </select>
        <button
          type="button"
          title={$_('In front of the text')}
          aria-label={$_('In front of the text')}
          aria-pressed={!!object.isInFront}
          onclick={() =>
            changeObject(object.id, { isInFront: object.isInFront ? undefined : true })}
        >
          <i class="ph-light ph-stack"></i>
        </button>
        <button
          type="button"
          title={$_('Delete')}
          aria-label={$_('Delete')}
          onclick={() => removeObject(object.id)}
        >
          <i class="ph-light ph-trash"></i>
        </button>
      </div>
    {/if}
  {/each}
  {#if _guides.x !== undefined}<span class="guide is-x" style:left="{_guides.x}px"></span>{/if}
  {#if _guides.y !== undefined}<span class="guide is-y" style:top="{_guides.y}px"></span>{/if}
</div>

<style>
  .objects {
    position: absolute;
    top: 0;
    left: 0;
    pointer-events: none;
  }
  .edge-object {
    outline: none;
    cursor: move;
    pointer-events: auto;
    touch-action: none;
  }
  .edge-object.is-writing {
    cursor: text;
  }
  .is-writing > .inside :global(.edge-words) {
    visibility: hidden;
  }
  .inside {
    width: 100%;
    height: 100%;
  }
  .frame {
    position: absolute;
    inset: -1px;
    border: 1px solid var(--color-primary);
    pointer-events: none;
  }
  .is-writing > .frame {
    border-style: dashed;
  }
  .handle {
    position: absolute;
    z-index: 2;
    width: 9px;
    height: 9px;
    margin: -5px 0 0 -5px;
    border: 1px solid var(--color-primary);
    border-radius: 50%;
    background: #fff;
  }
  .turn {
    top: calc(100% + 18px);
    left: 50%;
    background: var(--color-primary);
    cursor: grab;
  }
  .tools {
    font: 12px/1.4 var(--brand-font-sans);
    position: absolute;
    z-index: 5;
    display: flex;
    gap: 2px;
    align-items: center;
    padding: 3px;
    border: 1px solid var(--rb-line);
    border-radius: 6px;
    background: var(--color-base-100);
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.16);
    color: var(--color-base-content);
    font-family: var(--brand-font-sans);
    font-size: 12px;
    pointer-events: auto;
    transform: translate(-50%, -50%);
  }
  .tools.is-below {
    margin-top: 32px;
  }
  .tools :is(button, label) {
    display: flex;
    gap: 3px;
    align-items: center;
    height: 24px;
    margin: 0;
    padding: 0 5px;
    border: 1px solid transparent;
    border-radius: 4px;
    background: none;
    color: inherit;
    font-size: 14px;
  }
  .tools :is(button, label):hover {
    background: var(--rb-hover);
  }
  .tools [aria-pressed='true'] {
    border-color: var(--color-primary);
    background: var(--rb-press);
  }
  .tools input {
    width: 20px;
    height: 16px;
    padding: 0;
    border: 0;
    background: none;
  }
  .tools select {
    height: 24px;
    padding: 0 2px;
    border: 1px solid var(--rb-line);
    border-radius: 4px;
    background: var(--color-base-100);
    color: inherit;
    font: inherit;
  }
  .guide {
    position: absolute;
    border: 0 solid #e5397f;
  }
  .guide.is-x {
    top: 0;
    bottom: 0;
    border-left-width: 1px;
  }
  .guide.is-y {
    right: 0;
    left: 0;
    border-top-width: 1px;
  }
</style>
