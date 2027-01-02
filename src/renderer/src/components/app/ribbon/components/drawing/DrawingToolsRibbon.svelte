<script lang="ts">
  const _ = (key: string) => key

  import { _ as translate } from 'svelte-i18n'
  import { selectedShapes } from '../../../../../extensions/tiptap/CustomShapeExtension/shapeActions'
  import { _$_shapeSelection } from '../../../../../stores/shape.store'
  import RibbonGroup from '../RibbonGroup.svelte'
  import RibbonScroller from '../RibbonScroller.svelte'
  import {
    GenericFormatingEditorCommands,
    GenericFormattingComponentMap
  } from '../../../../common/actions/formatting'

  let { compact = false } = $props()

  type RibbonItem = {
    id: string
    component: any
    props: Record<string, any>
  }

  type RibbonSection = {
    id: string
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

  const shapeStyles = [
    { id: 'classic', label: _('Classic'), fill: '#ffffff', stroke: '#111827', effect: 'none' },
    { id: 'azure', label: _('Azure'), fill: '#dbeafe', stroke: '#2563eb', effect: 'shadow' },
    { id: 'emerald', label: _('Emerald'), fill: '#d1fae5', stroke: '#059669', effect: 'shadow' },
    { id: 'sunset', label: _('Sunset'), fill: '#ffedd5', stroke: '#ea580c', effect: 'shadow' },
    { id: 'rose', label: _('Rose'), fill: '#fce7f3', stroke: '#db2777', effect: 'shadow' },
    { id: 'violet', label: _('Violet'), fill: '#ede9fe', stroke: '#7c3aed', effect: 'shadow' },
    { id: 'mono', label: _('Mono'), fill: '#f1f5f9', stroke: '#475569', effect: 'none' }
  ]

  const applyShapeStyle = (style: (typeof shapeStyles)[number]) => {
    GenericFormatingEditorCommands.setShapeFill(style.fill)
    GenericFormatingEditorCommands.setShapeOutline(style.stroke)
    GenericFormatingEditorCommands.setShapeEffects(style.effect)
  }

  const PIXELS_PER_CM = 96 / 2.54
  const inCm = (pixels: number): string => (pixels / PIXELS_PER_CM).toFixed(2)
  let _shapeWidth = $state('')
  let _shapeHeight = $state('')
  $effect(() => {
    const shape = $_$_shapeSelection ? selectedShapes().at(-1)?.shape : undefined
    _shapeWidth = shape ? inCm(shape.width) : ''
    _shapeHeight = shape ? inCm(shape.height) : ''
  })

  const updateWidth = () => {
    const width = Number(_shapeWidth)
    if (!width) return
    GenericFormatingEditorCommands.setShapeSize(Math.round(width * PIXELS_PER_CM), undefined)
  }

  const updateHeight = () => {
    const height = Number(_shapeHeight)
    if (!height) return
    GenericFormatingEditorCommands.setShapeSize(undefined, Math.round(height * PIXELS_PER_CM))
  }

  const sections: RibbonSection[] = [
    {
      id: 'tools',
      items: [
        makeItem('FormatPainter'),
        makeItem('TextBoxSelect'),
        makeItem('ShapesSelect'),
        makeItem('EditShapeSelect', { __class: 'editor-select' }),
        makeItem('MergeShapesSelect', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'styles',
      items: [
        makeItem('ShapeFillSelect', { __class: 'editor-select' }),
        makeItem('ShapeOutlineSelect', { __class: 'editor-select' }),
        makeItem('ShapeEffectsSelect', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'arrange',
      items: [
        makeItem('ShapeGroupSelect', { __class: 'editor-select' }),
        makeItem('ShapeAlignSelect', { __class: 'editor-select' }),
        makeItem('ShapeRotateSelect', { __class: 'editor-select' }),
        makeItem('ShapeBringForwardSelect', { __class: 'editor-select' }),
        makeItem('ShapeSendBackwardSelect', { __class: 'editor-select' }),
        makeItem('ShapeSelectSelect', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'settings',
      items: [makeItem('ShapeSettingsSelect', { __class: 'editor-select' })].filter(Boolean)
    }
  ]
</script>

<RibbonScroller>
  {#each sections as section (section.id)}
    {#if section.id === 'styles'}
      <RibbonGroup label="Shape Styles">
        <div class="rb-gallery">
          {#each shapeStyles as style (style.id)}
            <button
              type="button"
              title={$translate(style.label)}
              aria-label={$translate(style.label)}
              on:click={() => applyShapeStyle(style)}
            >
              <span class="shape" style={`border-color:${style.stroke}; background:${style.fill}`}
              ></span>
            </button>
          {/each}
        </div>
      </RibbonGroup>
    {/if}
    <RibbonGroup items={section.items} {compact}>
      {#if section.id === 'arrange'}
        <div class="rb-fields" style="--rb-field-name: 40px">
          <label class="rb-field">
            <span>{$translate('Width')}</span>
            <input
              type="number"
              step="0.1"
              min="0"
              bind:value={_shapeWidth}
              on:change={updateWidth}
            />
            <span class="rb-unit">cm</span>
          </label>
          <label class="rb-field">
            <span>{$translate('Height')}</span>
            <input
              type="number"
              step="0.1"
              min="0"
              bind:value={_shapeHeight}
              on:change={updateHeight}
            />
            <span class="rb-unit">cm</span>
          </label>
        </div>
      {/if}
    </RibbonGroup>
  {/each}
</RibbonScroller>

<style>
  .shape {
    width: 34px;
    height: 24px;
    border: 2px solid;
    border-radius: 4px;
  }
</style>
