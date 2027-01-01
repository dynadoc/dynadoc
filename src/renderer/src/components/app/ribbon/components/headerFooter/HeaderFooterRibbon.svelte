<script lang="ts">
  /** The tab of a header or footer that is being changed. */
  import { onMount } from 'svelte'
  import { _ } from 'svelte-i18n'
  import type { Editor } from '@tiptap/core'
  import { edgeDistance } from '../../../../../extensions/tiptap/CustomPaginationExtension/edgeDrawing'
  import { bandOf } from '../../../../../extensions/tiptap/CustomPaginationExtension/HeadersFootersExtension'
  import { _$_edgeDialog, _$_edgeEdit } from '../../../../../stores/headersFooters.store'
  import { GenericFormattingComponentMap } from '../../../../common/actions/formatting'
  import GenericFormattingComponent from '../../../../common/actions/formatting/GenericFormattingComponent.svelte'
  import {
    addObject,
    canLink,
    closeEdge,
    edgeContext,
    foundPart,
    insertAutoText,
    linkEdge,
    openEdge,
    patchEdges,
    pickPicture,
    removeEdge,
    stepEdge,
    switchEdge
  } from '../../../../common/actions/formatting/headerFooter/headerFooterActions'
  import LineGallery from '../../../../common/actions/formatting/headerFooter/LineGallery.svelte'
  import ShapeGallery from '../../../../common/actions/formatting/headerFooter/ShapeGallery.svelte'
  import Layout from '../../../../common/layout/layout'
  import type { DropdownItem } from '../../../../common/dropdown/types'
  import RibbonGroup from '../RibbonGroup.svelte'
  import RibbonScroller from '../RibbonScroller.svelte'

  let { compact = false }: { compact?: boolean } = $props()

  const PX_PER_INCH = 96
  type Props = Record<string, unknown>
  type Tool = { component: typeof GenericFormattingComponent; props: Props }

  const tool = (icon: string, label: string, props: Props): Tool => ({
    component: GenericFormattingComponent,
    props: { __icon: `<i class="ph-light ph-${icon}"></i>`, __label: label, ...props }
  })
  const button = (icon: string, label: string, run: () => void): Tool =>
    tool(icon, label, { __onClick: run })
  const menu = (icon: string, label: string, items: DropdownItem[]): Tool =>
    tool(icon, label, {
      __layout: Layout.LAYOUT.SELECT,
      __class: 'editor-select',
      __selectDataProps: { __items: items }
    })
  const gallery = (icon: string, label: string, component: unknown): Tool =>
    tool(icon, label, {
      __layout: Layout.LAYOUT.SELECT,
      __class: 'editor-select',
      __selectData: component
    })

  const dates = (): DropdownItem[] => {
    const now = new Date()
    const styles: Intl.DateTimeFormatOptions[] = [
      { dateStyle: 'short' },
      { dateStyle: 'medium' },
      { dateStyle: 'long' },
      { dateStyle: 'full' },
      { dateStyle: 'short', timeStyle: 'short' },
      { timeStyle: 'short' }
    ]
    const texts = styles.map((style) => new Intl.DateTimeFormat(undefined, style).format(now))
    // As it is in the files of people everywhere.
    texts.push(now.toISOString().slice(0, 10))
    return [...new Set(texts)].map((text) => ({
      __label: text,
      __onClick: () => insertAutoText(text)
    }))
  }

  const pageNumber = GenericFormattingComponentMap.PageNumberSelect
  const parts: Tool[] = [
    menu('align-top', 'Header', [
      { __label: 'Edit Header', __onClick: () => openEdge('header') },
      { __label: 'Remove Header', __onClick: () => removeEdge('header') }
    ]),
    menu('align-bottom', 'Footer', [
      { __label: 'Edit Footer', __onClick: () => openEdge('footer') },
      { __label: 'Remove Footer', __onClick: () => removeEdge('footer') }
    ]),
    { component: pageNumber.component, props: pageNumber.props as Props },
    gallery('minus', 'Header Line', LineGallery)
  ]
  const contents: Tool[] = [
    menu('text-aa', 'AutoText', [
      { __label: '- Page -', __onClick: () => insertAutoText('- % -') },
      { __label: 'Page X', __onClick: () => insertAutoText(`${$_('Page')} %`) },
      {
        __label: 'Page X of Y',
        __onClick: () => insertAutoText($_('Page % of $'))
      },
      { __label: 'Page Number', __onClick: () => insertAutoText('%') },
      { __label: 'Number of Pages', __onClick: () => insertAutoText('$') }
    ]),
    menu('calendar-blank', 'Date and Time', dates()),
    button('image', 'Picture', pickPicture),
    button('textbox', 'Text Box', () =>
      addObject({
        width: 180,
        height: 34,
        stroke: '#7a7a7a',
        strokeWidth: 1,
        text: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: $_('Text') }] }]
        }
      })
    ),
    gallery('shapes', 'Shapes', ShapeGallery)
  ]
  const moves: Tool[] = [
    button('swap', 'Switch Header and Footer', switchEdge),
    button('caret-up', 'Previous', () => stepEdge(-1)),
    button('caret-down', 'Next', () => stepEdge(1))
  ]
  const ends: Tool[] = [
    button('sliders-horizontal', 'Header and Footer Options', () => _$_edgeDialog.set(true)),
    button('x-circle', 'Close', closeEdge)
  ]

  interface Shown {
    isFirstDifferent: boolean
    isEvenDifferent: boolean
    isLinked: boolean
    canLink: boolean
    top: number
    bottom: number
  }
  let _shown = $state.raw<Shown | null>(null)

  function look(): void {
    const context = edgeContext()
    if (!context) return
    const box = context.editor.storage.PaginationPlus as unknown as Parameters<typeof bandOf>[0]
    const inches = (edge: 'header' | 'footer'): number =>
      Number((edgeDistance(context.settings, edge, bandOf(box, edge)) / PX_PER_INCH).toFixed(2))
    _shown = {
      isFirstDifferent: !!context.settings.isFirstDifferent,
      isEvenDifferent: !!context.settings.isEvenDifferent,
      isLinked: foundPart(context).isLinked,
      canLink: canLink(context),
      top: inches('header'),
      bottom: inches('footer')
    }
  }
  $effect(() => {
    void $_$_edgeEdit
    look()
  })
  onMount(() => {
    const editor: Editor | undefined = edgeContext()?.editor
    editor?.on('transaction', look)
    return () => editor?.off('transaction', look)
  })

  const pixels = (event: Event): number =>
    Math.max(0, Number((event.currentTarget as HTMLInputElement).value) || 0) * PX_PER_INCH
</script>

<RibbonScroller>
  <RibbonGroup items={parts} {compact} />
  <RibbonGroup items={contents} {compact} />
  <RibbonGroup items={moves} {compact} />
  <RibbonGroup>
    <div class="rb-fields">
      <label>
        <input
          type="checkbox"
          checked={_shown?.isFirstDifferent}
          onchange={(event) =>
            patchEdges({ isFirstDifferent: event.currentTarget.checked || undefined })}
        />
        <span>{$_('Different First Page')}</span>
      </label>
      <label>
        <input
          type="checkbox"
          checked={_shown?.isEvenDifferent}
          onchange={(event) =>
            patchEdges({ isEvenDifferent: event.currentTarget.checked || undefined })}
        />
        <span>{$_('Different Odd & Even Pages')}</span>
      </label>
      <label>
        <input
          type="checkbox"
          disabled={!_shown?.canLink}
          checked={_shown?.canLink && _shown.isLinked}
          onchange={(event) => linkEdge(event.currentTarget.checked)}
        />
        <span>{$_('Link to Previous')}</span>
      </label>
    </div>
  </RibbonGroup>
  <RibbonGroup>
    <div class="rb-fields" style="--rb-field-name: 112px">
      <label class="rb-field">
        <span>{$_('Header from Top')}</span>
        <input
          type="number"
          step="0.1"
          min="0"
          max="5"
          value={_shown?.top}
          onchange={(event) => patchEdges({ headerTop: pixels(event) })}
        />
        <span class="rb-unit">in</span>
      </label>
      <label class="rb-field">
        <span>{$_('Footer from Bottom')}</span>
        <input
          type="number"
          step="0.1"
          min="0"
          max="5"
          value={_shown?.bottom}
          onchange={(event) => patchEdges({ footerBottom: pixels(event) })}
        />
        <span class="rb-unit">in</span>
      </label>
    </div>
  </RibbonGroup>
  <RibbonGroup items={ends} {compact} />
</RibbonScroller>
