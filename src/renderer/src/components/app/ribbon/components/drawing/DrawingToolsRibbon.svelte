<script lang="ts">
  const _ = (key: string) => key

  import { _ as translate } from 'svelte-i18n'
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
    { id: 'classic', label: _('Classic'), fill: '#111827', stroke: '#94a3b8', effect: 'none' },
    { id: 'azure', label: _('Azure'), fill: '#0b1f3a', stroke: '#60a5fa', effect: 'shadow' },
    { id: 'emerald', label: _('Emerald'), fill: '#0d241e', stroke: '#34d399', effect: 'shadow' },
    { id: 'sunset', label: _('Sunset'), fill: '#2b1208', stroke: '#fb923c', effect: 'shadow' },
    { id: 'rose', label: _('Rose'), fill: '#2a0f16', stroke: '#f472b6', effect: 'shadow' },
    { id: 'violet', label: _('Violet'), fill: '#1a102d', stroke: '#a78bfa', effect: 'shadow' },
    { id: 'mono', label: _('Mono'), fill: '#0f172a', stroke: '#e2e8f0', effect: 'none' }
  ]

  const applyShapeStyle = (style: (typeof shapeStyles)[number]) => {
    GenericFormatingEditorCommands.setShapeFill(style.fill)
    GenericFormatingEditorCommands.setShapeOutline(style.stroke)
    GenericFormatingEditorCommands.setShapeEffects(style.effect)
  }

  let _shapeWidth = $state('')
  let _shapeHeight = $state('')

  const updateWidth = () => {
    const width = Number(_shapeWidth)
    if (!width) return
    GenericFormatingEditorCommands.setShapeSize(width, undefined)
  }

  const updateHeight = () => {
    const height = Number(_shapeHeight)
    if (!height) return
    GenericFormatingEditorCommands.setShapeSize(undefined, height)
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
              step="1"
              min="1"
              bind:value={_shapeWidth}
              on:change={updateWidth}
            />
            <span class="rb-unit">in</span>
          </label>
          <label class="rb-field">
            <span>{$translate('Height')}</span>
            <input
              type="number"
              step="1"
              min="1"
              bind:value={_shapeHeight}
              on:change={updateHeight}
            />
            <span class="rb-unit">in</span>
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
