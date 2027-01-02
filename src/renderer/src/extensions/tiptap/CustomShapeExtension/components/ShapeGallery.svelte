<script lang="ts">
  /** All the shapes, in groups: to draw one, or to give another form to the selected ones. */
  import { _ } from 'svelte-i18n'
  import { _$_recentShapes } from '../../../../stores/shape.store'
  import { kindOf, SHAPE_GROUPS, type ShapeKind } from '../geometry/catalogue'
  import { shapeSvg } from '../paintShape'
  import { insertAtOnce, startDrawing } from '../drawTool'

  let {
    __closeContextMenu = () => {},
    __isHidden = () => false,
    __onPick
  }: {
    __closeContextMenu?: () => void
    /** The kinds that make no sense where the shape goes. */
    __isHidden?: (kind: ShapeKind) => boolean
    /** Without it, the shape is drawn in the page. */
    __onPick?: (kind: ShapeKind) => void
  } = $props()

  const groups = $derived(
    [
      ...($_$_recentShapes.length
        ? [
            {
              id: 'recent',
              name: 'Recently used shapes',
              shapes: $_$_recentShapes.flatMap((id) => kindOf(id) ?? [])
            }
          ]
        : []),
      ...SHAPE_GROUPS
    ]
      .map((group) => ({ ...group, shapes: group.shapes.filter((kind) => !__isHidden(kind)) }))
      .filter(({ shapes }) => shapes.length)
  )

  const SIZE = 20
  const HAND: Record<string, string> = {
    scribble: 'M1 14C4 2 8 2 8 9C8 17 12 18 13 10C14 3 18 4 19 9',
    curve: 'M1 16C6 16 4 4 10 4C16 4 14 16 19 16',
    polygon: 'M2 15L6 4L14 7L19 2L16 17Z'
  }

  function icon(kind: ShapeKind): string {
    if (kind.freehand) {
      return `<svg width="20" height="20" viewBox="0 0 20 20"><path d="${HAND[kind.freehand]}" fill="none" stroke="currentColor"/></svg>`
    }
    const [w, h] = kind.size ?? [96, 96]
    const ratio = SIZE / Math.max(w, h)
    const [width, height] = kind.isLine ? [18, 14] : [w * ratio, h * ratio]
    const look = {
      preset: kind.preset,
      stroke: 'currentColor',
      strokeWidth: 1,
      start: kind.start,
      end: kind.end
    }
    // The app gives every picture the size of its box.
    return `<span style="width:${Math.max(1, width)}px;height:${Math.max(1, height)}px">${shapeSvg(look, width, height)}</span>`
  }

  function pick(event: MouseEvent, kind: ShapeKind): void {
    __closeContextMenu()
    if (__onPick) return __onPick(kind)
    // From the keyboard there is no pointer to draw with.
    if (event.detail === 0 && insertAtOnce(kind.id)) return
    // The click that closes the menu is over when the drawing starts.
    setTimeout(() => startDrawing(kind.id))
  }

  /** The arrows go through the shapes, line by line. */
  function onKeydown(event: KeyboardEvent): void {
    const root = event.currentTarget as HTMLElement
    const buttons = [...root.querySelectorAll('button')]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (at < 0) return
    let to = at
    if (event.key === 'ArrowRight') to = at + 1
    else if (event.key === 'ArrowLeft') to = at - 1
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const here = buttons[at].getBoundingClientRect()
      const isDown = event.key === 'ArrowDown'
      const others = buttons
        .map((button, i) => ({ i, box: button.getBoundingClientRect() }))
        .filter(({ box }) => (isDown ? box.top > here.top + 4 : box.top < here.top - 4))
      const next = isDown ? others[0]?.box.top : others.at(-1)?.box.top
      to =
        others
          .filter(({ box }) => box.top === next)
          .sort((a, b) => Math.abs(a.box.left - here.left) - Math.abs(b.box.left - here.left))[0]
          ?.i ?? at
    } else return
    event.preventDefault()
    event.stopPropagation()
    buttons[Math.max(0, Math.min(buttons.length - 1, to))].focus()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="menu-panel gallery" data-role="shape-gallery" onkeydown={onKeydown}>
  {#each groups as group (group.id)}
    <div class="menu-head">{$_(group.name)}</div>
    <div class="tiles" role="group" aria-label={$_(group.name)}>
      {#each group.shapes as kind (kind.id)}
        <button
          type="button"
          title={$_(kind.name)}
          aria-label={$_(kind.name)}
          data-shape-kind={kind.id}
          onclick={(event) => pick(event, kind)}
        >
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          {@html icon(kind)}
        </button>
      {/each}
    </div>
  {/each}
</div>

<style>
  .gallery {
    width: 372px;
    max-width: calc(100vw - 16px);
    max-height: min(64vh, 560px);
    padding: 4px;
    overflow-y: auto;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, 29px);
    gap: 1px;
    padding: 2px 4px 6px;
  }
  button {
    display: grid;
    place-items: center;
    width: 29px;
    height: 29px;
    margin: 0;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 4px;
    background: none;
    color: inherit;
  }
  button:hover,
  button:focus-visible {
    outline: none;
    border-color: var(--color-primary);
    background: var(--rb-hover);
  }
  :global(html[data-device='phone']) .tiles {
    grid-template-columns: repeat(auto-fill, 40px);
  }
  :global(html[data-device='phone']) button {
    width: 40px;
    height: 40px;
  }
</style>
