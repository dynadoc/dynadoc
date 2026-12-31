<script lang="ts">
  import { _ } from 'svelte-i18n'
  import { onMount, onDestroy } from 'svelte'
  import { fade } from 'svelte/transition'
  import { get } from 'svelte/store'
  import type { Editor } from '@tiptap/core'

  import {
    GenericFormattingComponentMap,
    TableLayoutFormattingMap,
    type GenericFormattingComponentType,
    type GenericFormattingProps
  } from '../../../../common/actions/formatting'
  import { setToolSize } from '../../../../common/layout/toolSize'
  import Layout from '../../../../common/layout/layout'
  import { _$_wysiwygEditorsList } from '../../../../../stores/editor.store'

  type ToolModel = {
    id: string
    component: any
    props: GenericFormattingProps
  }

  let root = $state<HTMLDivElement | null>(null)
  let activeEditor: Editor | null = null
  let detachEditorListeners: (() => void) | null = null
  let detachActiveStore: (() => void) | null = null

  let hasSelection = false
  let isTableContext = $state(false)
  let isLinkContext = $state(false)
  let proximityOpacity = $state(1)
  let isDismissed = $state(false)

  const PROXIMITY_FADE_START_PX = 110
  const PROXIMITY_DISMISS_PX = 340
  const PROXIMITY_MIN_OPACITY = 0.18

  function distanceToRect(x: number, y: number, rect: DOMRect): number {
    const horizontal = Math.max(rect.left - x, 0, x - rect.right)
    const vertical = Math.max(rect.top - y, 0, y - rect.bottom)
    return Math.hypot(horizontal, vertical)
  }

  // Hidden until the next selection. The text keeps its selection and the
  // keyboard: what is typed next replaces it.
  function dismiss() {
    if (activeEditor && !activeEditor.state.selection.empty) isDismissed = true
  }

  function handleScroll({ target }: Event) {
    if (target instanceof Node && target.contains(activeEditor?.view.dom ?? null)) dismiss()
  }

  function handlePointerMove(event: PointerEvent) {
    // The BubbleMenu extension detaches the element when it is hidden. In
    // that state, or before the selection menu has been positioned, there is
    // nothing to fade.
    if (isDismissed || !root?.isConnected || !hasSelection || root.style.visibility === 'hidden')
      return

    const rect = root.getBoundingClientRect()
    if (!rect.width || !rect.height) return

    const distance = distanceToRect(event.clientX, event.clientY, rect)
    if (distance >= PROXIMITY_DISMISS_PX) {
      dismiss()
      return
    }

    if (distance <= PROXIMITY_FADE_START_PX) {
      proximityOpacity = 1
      return
    }

    const progress =
      (distance - PROXIMITY_FADE_START_PX) / (PROXIMITY_DISMISS_PX - PROXIMITY_FADE_START_PX)
    proximityOpacity = 1 - progress * (1 - PROXIMITY_MIN_OPACITY)
  }

  function resolveProps(source: GenericFormattingComponentType): GenericFormattingProps {
    if (typeof source?.props === 'function') {
      return source.props({})
    }
    return source?.props || {}
  }

  function makeTool(
    id: string,
    source: GenericFormattingComponentType,
    layout: keyof typeof Layout.LAYOUT_COMPONENTS = Layout.LAYOUT.ICON,
    extraProps: Record<string, any> = {}
  ): ToolModel {
    return {
      id,
      component: source.component,
      props: {
        ...resolveProps(source),
        __layout: layout,
        ...extraProps
      }
    }
  }

  setToolSize('small')

  const SELECT = Layout.LAYOUT.SELECT
  const fontPicker = makeTool(
    'font-picker',
    GenericFormattingComponentMap.FontPicker,
    Layout.LAYOUT.COLUMN
  )
  // The two rows of the mini toolbar of WPS and Word.
  const firstRow: ToolModel[] = [
    makeTool('font-inc', GenericFormattingComponentMap.FontSizeIncrease),
    makeTool('font-dec', GenericFormattingComponentMap.FontSizeDecrease),
    makeTool('line-spacing', GenericFormattingComponentMap.TextLineSpacing, SELECT),
    makeTool('bullet', GenericFormattingComponentMap.TextBullet),
    makeTool('number', GenericFormattingComponentMap.TextNumberList)
  ]
  const secondRow: ToolModel[] = [
    makeTool('bold', GenericFormattingComponentMap.TextBold),
    makeTool('italic', GenericFormattingComponentMap.TextItalic),
    makeTool('underline', GenericFormattingComponentMap.TextUnderline),
    makeTool('strike', GenericFormattingComponentMap.TextStrikethrough),
    makeTool('highlight', GenericFormattingComponentMap.TextHighlight, SELECT),
    makeTool('color', GenericFormattingComponentMap.TextColorSelect, SELECT),
    makeTool('align-left', GenericFormattingComponentMap.TextAlignLeft),
    makeTool('align-center', GenericFormattingComponentMap.TextAlignCenter),
    makeTool('align-right', GenericFormattingComponentMap.TextAlignRight),
    makeTool('align-justify', GenericFormattingComponentMap.TextAlignJustify),
    makeTool('format-painter', GenericFormattingComponentMap.FormatPainter)
  ]
  const linkTool = makeTool('hyperlink', GenericFormattingComponentMap.HyperlinkSelect, SELECT)
  const tableTools: ToolModel[] = [
    makeTool('table-insert', TableLayoutFormattingMap.TableInsertSelect, SELECT),
    makeTool('table-delete', TableLayoutFormattingMap.TableDeleteSelect, SELECT),
    makeTool('merge-cells', TableLayoutFormattingMap.MergeCells),
    makeTool('split-cells', TableLayoutFormattingMap.SplitCells)
  ]

  function computeContext(editor: Editor | null) {
    if (!editor) {
      hasSelection = false
      isTableContext = false
      isLinkContext = false
      return
    }

    const { empty } = editor.state.selection

    hasSelection = !empty

    isTableContext =
      editor.isActive('table') || editor.isActive('tableRow') || editor.isActive('tableCell')
    isLinkContext = editor.isActive('link')
  }

  function bindEditor(nextEditor: Editor | null) {
    if (activeEditor === nextEditor) {
      computeContext(nextEditor)
      return
    }

    if (detachEditorListeners) {
      detachEditorListeners()
      detachEditorListeners = null
    }

    activeEditor = nextEditor

    if (!nextEditor) {
      computeContext(null)
      return
    }

    const update = () => {
      computeContext(nextEditor)
      if (hasSelection) proximityOpacity = 1
    }

    // Handle Right-Click Event to close the Bubble Menu
    const handleContextMenu = (event: MouseEvent) => {
      if (!nextEditor) return

      // Clear text selection by collapsing it to a single cursor point
      // at the position where the right-click occurred
      const pos = nextEditor.view.posAtCoords({ x: event.clientX, y: event.clientY })
      if (pos) {
        nextEditor.commands.setTextSelection(pos.inside >= 0 ? pos.inside : pos.pos)
      } else {
        // Fallback safety baseline: completely blur/empty selection if coordinate mapping fails
        nextEditor.commands.blur()
      }

      // Update local state variables immediately so the DOM reacts without lag
      computeContext(nextEditor)
    }

    const show = () => {
      isDismissed = false
    }

    nextEditor.on('selectionUpdate', show)
    nextEditor.on('selectionUpdate', update)
    nextEditor.on('transaction', update)
    nextEditor.on('focus', update)
    nextEditor.on('blur', update)

    // Append standard DOM listener to the editor wrapper element container
    nextEditor.view.dom.addEventListener('contextmenu', handleContextMenu)
    window.addEventListener('pointermove', handlePointerMove, { passive: true })
    window.addEventListener('scroll', handleScroll, { passive: true, capture: true })

    computeContext(nextEditor)

    detachEditorListeners = () => {
      nextEditor.off('selectionUpdate', show)
      nextEditor.off('selectionUpdate', update)
      nextEditor.off('transaction', update)
      nextEditor.off('focus', update)
      nextEditor.off('blur', update)

      // Clean up the DOM event listener to prevent structural memory leaks
      nextEditor.view.dom.removeEventListener('contextmenu', handleContextMenu)
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('scroll', handleScroll, { capture: true })
    }
  }

  onMount(() => {
    const activeStore = _$_wysiwygEditorsList.getActive()

    const sync = (entry: any) => {
      bindEditor(entry?.editor || null)
    }

    detachActiveStore = activeStore.subscribe(sync)
    sync(get(activeStore))
  })

  onDestroy(() => {
    detachActiveStore?.()
    detachEditorListeners?.()
  })
</script>

{#snippet tools(list: ToolModel[])}
  {#each list as tool (tool.id)}
    <svelte:component this={tool.component} {...tool.props} />
  {/each}
{/snippet}

<!-- The text stays selected while a tool is used. Inputs still take the focus. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={root}
  transition:fade={{ duration: 90 }}
  style:opacity={isDismissed ? 0 : proximityOpacity}
  inert={isDismissed}
  onmouseenter={() => (proximityOpacity = 1)}
  onmousedown={(event) => {
    if (!(event.target as Element).closest('input')) event.preventDefault()
  }}
  class="menu-panel bubble-menu-panel"
  data-role="bubble-menu"
>
  <div class="tools">
    {@render tools([fontPicker])}
    {@render tools(firstRow)}
  </div>
  <div class="tools">
    {@render tools(secondRow)}
    {#if isLinkContext}{@render tools([linkTool])}{/if}
  </div>
  {#if isTableContext}
    <div class="tools table">{@render tools(tableTools)}</div>
  {/if}
</div>

<style>
  .bubble-menu-panel {
    padding: 5px;
    transition: opacity 100ms ease-out;
  }
  .tools {
    display: flex;
    gap: 1px;
    align-items: center;
  }
  .tools + .tools {
    margin-top: 3px;
  }
  .table {
    padding-top: 3px;
    border-top: 1px solid var(--rb-line);
  }
</style>
