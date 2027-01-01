<script lang="ts">
  /**
   * The header or footer of a page while it is changed: the only one with an
   * editor. The page keeps its copy, hidden, which measures the room it needs.
   */
  import type { Editor } from '@tiptap/core'
  import { onMount, untrack } from 'svelte'
  import { _ } from 'svelte-i18n'
  import {
    drawLine,
    edgeDistance
  } from '../../../../../extensions/tiptap/CustomPaginationExtension/edgeDrawing'
  import { bandOf } from '../../../../../extensions/tiptap/CustomPaginationExtension/HeadersFootersExtension'
  import {
    partOf,
    type EdgePart,
    type HeadersFooters
  } from '../../../../../extensions/tiptap/CustomPaginationExtension/headersFooters'
  import {
    pageEdges,
    readPages
  } from '../../../../../extensions/tiptap/CustomPaginationExtension/pageLayout'
  import {
    pageNumberText,
    type PageEdge,
    type PageInfo
  } from '../../../../../extensions/tiptap/CustomPaginationExtension/pageNumbers'
  import { _$_edgeObject, _$_edgeTextEditor } from '../../../../../stores/headersFooters.store'
  import { _$_ribbonActiveTab, RibbonType } from '../../../../../stores/ribbon.store'
  import EdgeObjects from './EdgeObjects.svelte'
  import { createTextEditor, startWriting, syncText } from './edgeTextEditor'
  import { changePart, closeEdge, openEdge } from './headerFooterActions'

  let { editor, page, edge }: { editor: Editor; page: number; edge: PageEdge } = $props()

  const box = $derived(
    editor.storage.PaginationPlus as unknown as Parameters<typeof bandOf>[0] & {
      pageWidth: number
      pageHeight: number
      marginLeft: number
      marginRight: number
    }
  )

  let _root = $state<HTMLElement>()
  let _text = $state<HTMLElement>()
  let _settings = $state.raw<HeadersFooters>(editor.storage.headersFooters.settings)
  let _pages = $state.raw<PageInfo[]>(readPages(editor.view.dom, new Set()))
  /** From the top of the pages: the page, and the end of its header or start of its footer. */
  /** The text looks as in the pages, which are not in here. */
  const { fontFamily, fontSize, lineHeight } = getComputedStyle(editor.view.dom)
  let _place = $state<{ top: number; border: number } | null>(null)
  let _editor: Editor | null = null

  const found = $derived(partOf(_settings, edge, page, _pages))
  const distance = $derived(edgeDistance(_settings, edge, bandOf(box, edge)))
  const name = $derived(
    $_(
      found.kind === 'first'
        ? edge === 'header'
          ? 'First Page Header'
          : 'First Page Footer'
        : found.kind === 'even'
          ? edge === 'header'
            ? 'Even Page Header'
            : 'Even Page Footer'
          : _settings.isEvenDifferent
            ? edge === 'header'
              ? 'Odd Page Header'
              : 'Odd Page Footer'
            : edge === 'header'
              ? 'Header'
              : 'Footer'
    )
  )

  function follow(): void {
    const frame = _root?.parentElement
    const edges = editor.isDestroyed ? null : pageEdges(editor.view.dom)
    const host = edges?.[page - 1]?.[edge]
    if (!frame || !host) return closeEdge()
    const outer = frame.getBoundingClientRect()
    const inner = host.getBoundingClientRect()
    const scale = outer.width / frame.offsetWidth || 1
    const [top, bottom] = [(inner.top - outer.top) / scale, (inner.bottom - outer.top) / scale]
    _place =
      edge === 'header' ? { top, border: bottom } : { top: bottom - box.pageHeight, border: top }
    writeFields()
  }

  /** The numbers in the text are those of this page. */
  function writeFields(): void {
    const labels = editor.storage.pageNumbers?.labels ?? []
    for (const field of _root?.querySelectorAll<HTMLElement>('[data-page-field]') ?? []) {
      const value =
        field.dataset.pageField === 'pages' ? labels.length : (labels[page - 1]?.value ?? page)
      const look = { align: 'left' as const, format: field.dataset.format ?? 'decimal' }
      const text = pageNumberText(look, value, labels.length)
      if (field.textContent !== text) field.textContent = text
    }
  }

  onMount(() => {
    const frame = _root?.parentElement
    let next = 0
    const later = (): void => {
      cancelAnimationFrame(next)
      // After the pages are drawn, which is one frame after the change.
      next = requestAnimationFrame(() => {
        next = requestAnimationFrame(follow)
      })
    }
    const read = (): void => {
      const { settings } = editor.storage.headersFooters
      if (settings !== _settings) _settings = settings
      const pages = readPages(editor.view.dom, new Set())
      if (JSON.stringify(pages) !== JSON.stringify(_pages)) _pages = pages
      later()
    }
    editor.on('transaction', read)
    const observer = new ResizeObserver(later)
    observer.observe(editor.view.dom)
    frame?.classList.add('is-editing-edges')
    // No text of the page is selected, so its small toolbar goes away.
    editor.commands.setTextSelection(editor.state.selection.to)
    // Its tab opens with it, and the one before comes back.
    const tab = $_$_ribbonActiveTab
    _$_ribbonActiveTab.set(RibbonType.header_footer)
    return () => {
      cancelAnimationFrame(next)
      editor.off('transaction', read)
      observer.disconnect()
      frame?.classList.remove('is-editing-edges')
      _$_edgeTextEditor.set(null)
      if ($_$_ribbonActiveTab === RibbonType.header_footer) _$_ribbonActiveTab.set(tab)
    }
  })

  /** Whether it is on the screen with some room around it. */
  function isSeen(node: Element | null): boolean {
    const pane = node?.closest('.editor-shell')
    if (!node || !pane) return false
    const [inner, outer] = [node.getBoundingClientRect(), pane.getBoundingClientRect()]
    return inner.top > outer.top + 40 && inner.bottom < outer.bottom - 60
  }

  // The copy on the page is hidden while it is changed here.
  $effect(() => {
    editor.storage.headersFooters.live = { page, edge }
    editor.storage.headersFooters.refresh?.()
    follow()
    const first = requestAnimationFrame(() =>
      _root?.querySelector('.edge-text')?.scrollIntoView({
        block: isSeen(_root.querySelector('.border')) ? 'nearest' : 'center'
      })
    )
    return () => {
      cancelAnimationFrame(first)
      editor.storage.headersFooters.live = null
      editor.storage.headersFooters.refresh?.()
    }
  })

  // One editor for each header or footer.
  $effect(() => {
    void page
    void edge
    if (!_text) return undefined
    // What it shows is kept by the effect below: the editor itself stays.
    const content = untrack(() => found.part?.content)
    const text = createTextEditor(editor, _text, content, (content) => {
      changePart({ content }, `text:${page}:${edge}`)
      writeFields()
    })
    _editor = text
    const claim = (): void => {
      _$_edgeObject.set(null)
      _$_edgeTextEditor.set(text)
    }
    text.on('focus', claim)
    if (!untrack(() => $_$_edgeObject)) {
      _$_edgeTextEditor.set(text)
      startWriting(text)
    }
    return () => {
      _editor = null
      text.destroy()
    }
  })

  $effect(() => {
    const content = found.part?.content
    if (_editor && !_editor.isDestroyed) syncText(_editor, content)
    writeFields()
  })

  function rule(
    node: HTMLElement,
    line: EdgePart | null
  ): { update: (part: EdgePart | null) => void } {
    function draw(next: EdgePart | null): void {
      node.replaceChildren(...(next?.line ? [drawLine(next.line)] : []))
    }
    draw(line)
    return { update: draw }
  }

  function onPointerdown(event: PointerEvent): void {
    const target = event.target as Element
    if (!editor.view.dom.contains(target)) {
      // On the page and beside what is in the header: nothing is selected.
      if (target === _root) _$_edgeObject.set(null)
      return
    }
    const host = target.closest('.rm-page-header, .rm-page-footer')
    if (!host) return closeEdge()
    if (target.closest('.page-number')) return
    // The header of another page, or the footer: the editor goes there.
    const next: PageEdge = host.matches('.rm-page-footer') ? 'footer' : 'header'
    const there = pageEdges(editor.view.dom).findIndex((edges) => edges[next] === host) + 1
    event.preventDefault()
    if (there && (there !== page || next !== edge)) openEdge(next, there)
    else _editor?.commands.focus('end')
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    const layers = [...document.querySelectorAll('.ld-shell, .menu-panel')]
    if (layers.some((layer) => layer.getClientRects().length)) return
    event.preventDefault()
    closeEdge()
    editor.commands.focus()
  }
</script>

<svelte:window onpointerdowncapture={onPointerdown} onkeydown={onKeydown} />

<div
  bind:this={_root}
  class="page is-{edge}"
  class:is-placed={_place}
  data-role="header-footer-editor"
  data-no-print
  style:top="{_place?.top ?? 0}px"
  style:width="{box.pageWidth}px"
  style:height="{box.pageHeight}px"
  style:font="{fontSize}/{lineHeight}
  {fontFamily}"
>
  <div class="border" style:top="{(_place?.border ?? 0) - (_place?.top ?? 0)}px">
    <span class="tag">
      {name}{#if found.isLinked}&nbsp;· {$_('Same as Previous')}{/if}
    </span>
  </div>
  <div
    class="edge-text"
    style:top={edge === 'header' ? `${distance}px` : 'auto'}
    style:bottom={edge === 'footer' ? `${distance}px` : 'auto'}
    style:left="{box.marginLeft}px"
    style:right="{box.marginRight}px"
  >
    {#if edge === 'footer'}<div use:rule={found.part}></div>{/if}
    <div class="text" bind:this={_text}></div>
    {#if edge === 'header'}<div use:rule={found.part}></div>{/if}
  </div>
  <EdgeObjects
    {editor}
    objects={found.part?.objects ?? []}
    width={box.pageWidth}
    height={box.pageHeight}
    margins={[box.marginLeft, box.marginRight]}
    onPaint={() => queueMicrotask(writeFields)}
  />
</div>

<style>
  .page {
    position: absolute;
    left: 0;
    z-index: 6;
    /* Not hidden: the cursor is put in it before it has its place. */
    opacity: 0;
    pointer-events: none;
  }
  .page.is-placed {
    opacity: 1;
  }
  .border {
    position: absolute;
    right: 0;
    left: 0;
    height: 0;
    border-top: 1px dashed color-mix(in srgb, #000 35%, transparent);
    font: 10.5px/1.4 var(--brand-font-sans);
    user-select: none;
  }
  .tag {
    position: absolute;
    inset-inline-start: 8px;
    padding: 2px 6px;
    border: 1px solid var(--rb-line);
    background: var(--color-base-200);
    color: var(--color-base-content);
    font-size: 10.5px;
    white-space: nowrap;
  }
  .is-header .tag {
    top: 0;
  }
  .is-footer .tag {
    bottom: 100%;
  }
  .edge-text {
    position: absolute;
    pointer-events: auto;
    cursor: text;
  }
</style>
