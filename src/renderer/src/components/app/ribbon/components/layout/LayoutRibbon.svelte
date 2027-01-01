<script lang="ts">
  import RibbonGroup from '../RibbonGroup.svelte'
  import RibbonScroller from '../RibbonScroller.svelte'
  import { _ } from 'svelte-i18n'

  import GenericRibbon from '../GenericRibbon.svelte'
  import type { Group } from '../utils/utils'

  import {
    GenericFormattingComponentMap,
    GenericFormatingEditorCommands
  } from '../../../../common/actions/formatting'
  import {
    _$_ribbonContext,
    _$_ribbonAutoHidden,
    _$_ribbonUserVisible
  } from '../../../../../stores/ribbon.store'
  import { _$_wysiwygEditorsList } from '../../../../../stores/editor.store'
  import type { PaginationPlusOptions } from '../../../../../extensions/tiptap/utils/common.utils'
  import { createExcelItemSafe, createTableItem } from '../excel/utils/excelRibbonUtils'
  import PositioningRibbonGroup from './PositioningRibbonGroup.svelte'

  // import {
  //   fluentUIconMargin,
  //   fluentUIconPageOrientation,
  //   fluentUIconPageFit,
  //   fluentUIconColumnTriple,
  //   fluentUIconNumberRow,
  //   fluentUIconMoreCircle,
  //   fluentUIconBorder,
  //   fluentUIconColorFill
  // } from '../../../../common/actions/formatting'
  import { fluentUIcons } from '../../../../common/icons/Icons'

  let { compact = false } = $props()

  type RibbonItem = {
    id: string
    component: any
    props: Record<string, any>
  }

  type ToolGroup = {
    id: string
    label: string
    items: RibbonItem[]
  }

  const makeItem = (
    key: keyof typeof GenericFormattingComponentMap,
    overrides: Record<string, any> = {}
  ) => {
    const entry = GenericFormattingComponentMap[key]
    if (!entry) return null
    const baseProps = typeof entry.props === 'function' ? entry.props({}) : entry.props
    return {
      id: key.toString(),
      component: entry.component,
      props: { ...baseProps, ...overrides }
    }
  }

  const PX_PER_INCH = 96

  let marginTop = $state('1')
  let marginBottom = $state('1')
  let marginLeft = $state('1')
  let marginRight = $state('1')
  let isEditingMargins = $state(false)

  const inchToPx = (value: string) => {
    const n = Number(value)
    if (Number.isNaN(n) || !Number.isFinite(n)) return null
    return Number((n * PX_PER_INCH).toFixed(2))
  }

  const pxToInch = (value: number | null | undefined) => {
    if (!value || Number.isNaN(value)) return ''
    const inches = value / PX_PER_INCH
    return Number(inches.toFixed(2)).toString()
  }

  const applyMargins = () => {
    // return
    const top = inchToPx(marginTop)
    const bottom = inchToPx(marginBottom)
    const left = inchToPx(marginLeft)
    const right = inchToPx(marginRight)
    if (top === null || bottom === null || left === null || right === null) return
    // _$_ribbonAutoHidden.set(false)
    // _$_ribbonUserVisible.set(true)
    GenericFormatingEditorCommands.updatePageMargins({ top, bottom, left, right })
  }

  const keepRibbonVisible = () => {
    // _$_ribbonAutoHidden.set(false)
    // _$_ribbonUserVisible.set(true)
  }

  const formatPageSize = (options?: PaginationPlusOptions | null) => {
    if (!options) return ''
    const width = Number((options.pageWidth / PX_PER_INCH).toFixed(2))
    const height = Number((options.pageHeight / PX_PER_INCH).toFixed(2))
    return `${width} × ${height} in`
  }

  const getOrientationLabel = (options?: PaginationPlusOptions | null) => {
    if (!options) return ''
    return options.pageWidth >= options.pageHeight ? $_('Landscape') : $_('Portrait')
  }

  const activeEntryStore = _$_wysiwygEditorsList.getActive()
  let activeEntry = $derived($activeEntryStore)
  let paginationOptions: PaginationPlusOptions | null = $state(null)
  let paginationUnsubscribe: (() => void) | null = null

  $effect(() => {
    const editorId = activeEntry?.id?.toString()
    paginationUnsubscribe?.()
    paginationOptions = null
    if (!editorId) return
    const store = _$_wysiwygEditorsList.getPaginationOptionsStore(editorId)
    if (!store) return
    paginationUnsubscribe = store.subscribe((next) => {
      paginationOptions = next
      if (!next || isEditingMargins) return
      marginTop = pxToInch(next.marginTop)
      marginBottom = pxToInch(next.marginBottom)
      marginLeft = pxToInch(next.marginLeft)
      marginRight = pxToInch(next.marginRight)
    })
    return () => paginationUnsubscribe?.()
  })

  const baseGroups: Group[] = [
    {
      id: 'layout-margin',
      title: 'Margins',
      items: [
        {
          id: 'margin',
          variant: 'primary',
          body: {
            component: GenericFormattingComponentMap.MarginSelect.component,
            props: {
              ...GenericFormattingComponentMap.MarginSelect.props,
              __icon: `<div class="text-base-content-600 w-[25px] max-w-[max-content]">${fluentUIcons.fluentUIconMargin}</div>`
            }
          }
        }
      ]
    },
    {
      id: 'layout-orientation',
      title: 'Orientation',
      items: [
        {
          id: 'orientation',
          variant: 'primary',
          body: {
            component: GenericFormattingComponentMap.PageOrientationSelect.component,
            props: {
              ...GenericFormattingComponentMap.PageOrientationSelect.props,
              __icon: `<div class="text-base-content-600 w-[25px] max-w-[max-content]">${fluentUIcons.fluentUIconPageOrientation}</div>`
            }
          }
        }
      ]
    },
    {
      id: 'layout-size',
      title: 'Page Size',
      items: [
        {
          id: 'page-size',
          variant: 'primary',
          body: {
            component: GenericFormattingComponentMap.PageSizeSelect.component,
            props: {
              ...GenericFormattingComponentMap.PageSizeSelect.props,
              __icon: `<div class="text-base-content-600 w-[25px] max-w-[max-content]">${fluentUIcons.fluentUIconPageFit}</div>`
            }
          }
        }
      ]
    },
    {
      id: 'layout-columns',
      title: 'Columns',
      items: [
        {
          id: 'columns',
          variant: 'primary',
          body: {
            component: GenericFormattingComponentMap.ColumnsSelect.component,
            props: {
              ...GenericFormattingComponentMap.ColumnsSelect.props,
              __icon: `<div class="text-base-content-600 w-[25px] max-w-[max-content]">${fluentUIcons.fluentUIconColumnTriple}</div>`
            }
          }
        }
      ]
    },
    {
      id: 'layout-line-numbers',
      title: 'Line Numbers',
      items: [
        {
          id: 'line-numbers',
          variant: 'primary',
          body: {
            component: GenericFormattingComponentMap.LineNumberSelect.component,
            props: {
              ...GenericFormattingComponentMap.LineNumberSelect.props,
              __icon: `<div class="text-base-content-600 w-[25px] max-w-[max-content]">${fluentUIcons.fluentUIconNumberRow}</div>`
            }
          }
        }
      ]
    },
    {
      id: 'layout-borders',
      title: 'Borders',
      items: [
        {
          id: 'border',
          variant: 'primary',
          body: {
            component: GenericFormattingComponentMap.BorderSelect.component,
            props: {
              ...GenericFormattingComponentMap.BorderSelect.props,
              __icon: `<div class="text-base-content-600 w-[25px] max-w-[max-content]">${fluentUIcons.fluentUIconBorder}</div>`
            }
          }
        }
      ]
    },
    {
      id: 'layout-background',
      title: 'Page Color',
      items: [
        {
          id: 'background',
          variant: 'primary',
          body: {
            component: GenericFormattingComponentMap.ColorFillSelect.component,
            props: {
              ...GenericFormattingComponentMap.ColorFillSelect.props,
              __icon: `<div class="text-base-content-600 w-[25px] max-w-[max-content]">${fluentUIcons.fluentUIconColorFill}</div>`
            }
          }
        }
      ]
    },
    {
      id: 'layout-more',
      title: 'More',
      items: [
        {
          id: 'more-options',
          variant: 'primary',
          body: {
            component: GenericFormattingComponentMap.MoreSelect.component,
            props: {
              ...GenericFormattingComponentMap.MoreSelect.props,
              __icon: `<div class="text-base-content-600 w-[25px] max-w-[max-content]">${fluentUIcons.fluentUIconMoreCircle}</div>`
            }
          }
        }
      ]
    }
  ]

  const sheetGroups: Group[] = [
    {
      id: 'sheet-themes',
      title: 'Themes',
      items: [
        createExcelItemSafe('Themes'),
        createExcelItemSafe('Colors'),
        createExcelItemSafe('Fonts')
      ].filter(Boolean)
    },
    {
      id: 'sheet-scale',
      title: 'Scale to Fit',
      items: [
        createExcelItemSafe('ScaleToFit'),
        createExcelItemSafe('PrintArea'),
        createExcelItemSafe('Breaks')
      ].filter(Boolean)
    },
    {
      id: 'sheet-options',
      title: 'Sheet Options',
      items: [createTableItem('ViewGridlines'), createExcelItemSafe('Headings')].filter(Boolean)
    },
    {
      id: 'sheet-arrange',
      title: 'Arrange',
      items: [
        createExcelItemSafe('BringForward'),
        createExcelItemSafe('SendBackward'),
        createExcelItemSafe('SelectionPane')
      ].filter(Boolean)
    }
  ].filter((group) => group.items.length)

  const positioningGroups: Group[] = $_$_ribbonContext.hasPositionableNode
    ? [
        {
          id: 'layout-positioning',
          title: 'Position',
          items: [
            {
              id: 'positioning-controls',
              variant: 'primary',
              body: {
                component: PositioningRibbonGroup,
                props: {}
              }
            }
          ]
        }
      ]
    : []

  const editorGroups: ToolGroup[] = [
    {
      id: 'page-setup',
      label: $_('Page Setup'),
      items: [
        makeItem('MarginSelect', { __class: 'editor-select', __label: $_('Margins') }),
        makeItem('PageOrientationSelect', { __class: 'editor-select', __label: $_('Orientation') }),
        makeItem('PageSizeSelect', { __class: 'editor-select', __label: $_('Size') }),
        makeItem('ColumnsSelect', { __class: 'editor-select' }),
        makeItem('TextDirection', { __label: $_('Text Direction') })
      ].filter(Boolean)
    },
    {
      id: 'page-background',
      label: $_('Page Background'),
      items: [
        makeItem('BorderSelect', { __class: 'editor-select', __label: $_('Page Borders') }),
        makeItem('ColorFillSelect', { __class: 'editor-select', __label: $_('Page Color') }),
        makeItem('WatermarkSelect', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'page-elements',
      label: $_('Page Elements'),
      items: [
        makeItem('LineNumberSelect', { __class: 'editor-select' }),
        makeItem('CoverPageSelect', { __class: 'editor-select' }),
        makeItem('BlankPageSelect'),
        makeItem('TableOfContentsSelect', { __class: 'editor-select' }),
        makeItem('BreaksSelect', { __class: 'editor-select' }),
        makeItem('SectionPaneSelect'),
        makeItem('DeleteSectionSelect')
      ].filter(Boolean)
    },
    {
      id: 'headers',
      label: $_('Headers & Footers'),
      items: [
        makeItem('PageNumberSelect', { __class: 'editor-select', __label: $_('Page Number') }),
        makeItem('HeaderFooterSelect', { __class: 'editor-select', __label: $_('Header') })
      ].filter(Boolean)
    }
  ]

  const groups: Group[] = $_$_ribbonContext.inSheet
    ? [...positioningGroups, ...sheetGroups]
    : [...positioningGroups, ...baseGroups]
</script>

<div on:pointerdown|capture={keepRibbonVisible}>
  {#if $_$_ribbonContext.inSheet}
    <GenericRibbon __groups={groups} />
  {:else}
    <RibbonScroller>
      {#if $_$_ribbonContext.hasPositionableNode}
        <RibbonGroup label="Position">
          <PositioningRibbonGroup />
        </RibbonGroup>
      {/if}
      {#each editorGroups as group (group.id)}
        <RibbonGroup label={group.label} items={group.items} {compact}>
          {#if group.id === 'page-setup'}
            <div
              class="rb-fields"
              style="--rb-field-name: 44px"
              title={paginationOptions
                ? `${formatPageSize(paginationOptions)}, ${getOrientationLabel(paginationOptions)}`
                : undefined}
            >
              <label class="rb-field">
                <span>{$_('Top')}</span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  bind:value={marginTop}
                  on:focus={() => (isEditingMargins = true)}
                  on:blur={() => (isEditingMargins = false)}
                  on:change={applyMargins}
                />
                <span class="rb-unit">in</span>
              </label>
              <label class="rb-field">
                <span>{$_('Bottom')}</span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  bind:value={marginBottom}
                  on:focus={() => (isEditingMargins = true)}
                  on:blur={() => (isEditingMargins = false)}
                  on:change={applyMargins}
                />
                <span class="rb-unit">in</span>
              </label>
              <label class="rb-field">
                <span>{$_('Left')}</span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  bind:value={marginLeft}
                  on:focus={() => (isEditingMargins = true)}
                  on:blur={() => (isEditingMargins = false)}
                  on:change={applyMargins}
                />
                <span class="rb-unit">in</span>
              </label>
              <label class="rb-field">
                <span>{$_('Right')}</span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  bind:value={marginRight}
                  on:focus={() => (isEditingMargins = true)}
                  on:blur={() => (isEditingMargins = false)}
                  on:change={applyMargins}
                />
                <span class="rb-unit">in</span>
              </label>
            </div>
          {/if}
        </RibbonGroup>
      {/each}
    </RibbonScroller>
  {/if}
</div>
