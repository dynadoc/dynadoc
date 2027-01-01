<script lang="ts">
  import RibbonGroup from '../RibbonGroup.svelte'
  import RibbonScroller from '../RibbonScroller.svelte'
  import { _ } from 'svelte-i18n'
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

  const effects = [
    { id: null, label: $_('None') },
    { id: 'dynamic', label: $_('Dynamic') },
    { id: 'appear', label: $_('Appear') },
    { id: 'blinds', label: $_('Blinds') },
    { id: 'box', label: $_('Box') },
    { id: 'checker', label: $_('Checkerboard') }
  ]

  const applyEffect = (id: string | null) => {
    if (!id) {
      GenericFormatingEditorCommands.unwrapAnimation()
      return
    }
    GenericFormatingEditorCommands.wrapWithAnimation(id, 1)
  }

  let _duration = $state('0.50')
  let _delay = $state('0.00')

  const applyDuration = () => {
    const value = Number(_duration)
    if (!Number.isFinite(value)) return
    GenericFormatingEditorCommands.setAnimationDuration(Math.max(0, value))
  }

  const applyDelay = () => {
    const value = Number(_delay)
    if (!Number.isFinite(value)) return
    GenericFormatingEditorCommands.setAnimationDelay(Math.max(0, value))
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

  const sections: RibbonSection[] = [
    {
      id: 'preview',
      items: [makeItem('AnimationPreview')].filter(Boolean)
    },
    {
      id: 'effect-options',
      items: [
        makeItem('AnimationEffectOptionsSelect', { __class: 'editor-select' }),
        makeItem('TextAnimationSelect', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'timing',
      items: [
        makeItem('AnimationStartSelect', { __class: 'editor-select' }),
        makeItem('AnimationDurationSelect', { __class: 'editor-select' }),
        makeItem('AnimationDelaySelect', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'manage',
      items: [makeItem('AnimationDelete'), makeItem('AnimationPane')].filter(Boolean)
    }
  ]
</script>

<RibbonScroller>
  <RibbonGroup items={sections[0].items} {compact} />
  <RibbonGroup label="Animations">
    <div class="rb-gallery">
      {#each effects as effect (effect.id)}
        <button type="button" on:click={() => applyEffect(effect.id)} title={effect.label}>
          <i class="ph-bold ph-star effect"></i>
          <span>{effect.label}</span>
        </button>
      {/each}
    </div>
  </RibbonGroup>
  {#each sections.slice(1) as section (section.id)}
    <RibbonGroup items={section.items} {compact}>
      {#if section.id === 'timing'}
        <div class="rb-fields" style="--rb-field-name: 52px">
          <label class="rb-field">
            <span>{$_('Duration')}</span>
            <input
              type="number"
              step="0.01"
              min="0"
              bind:value={_duration}
              on:change={applyDuration}
            />
            <span class="rb-unit">s</span>
          </label>
          <label class="rb-field">
            <span>{$_('Delay')}</span>
            <input type="number" step="0.01" min="0" bind:value={_delay} on:change={applyDelay} />
            <span class="rb-unit">s</span>
          </label>
        </div>
      {/if}
    </RibbonGroup>
  {/each}
</RibbonScroller>

<style>
  .effect {
    color: var(--color-primary);
    font-size: 20px;
  }
</style>
