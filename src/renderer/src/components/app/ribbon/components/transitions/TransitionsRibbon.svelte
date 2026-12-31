<script lang="ts">
  import RibbonGroup from '../RibbonGroup.svelte'
  import RibbonScroller from '../RibbonScroller.svelte'
  import { _ } from 'svelte-i18n'
  import { onDestroy, onMount } from 'svelte'
  import { NodeSelection } from 'prosemirror-state'

  import {
    GenericFormatingEditorCommands,
    GenericFormattingComponentMap
  } from '../../../../common/actions/formatting'
  import { _$_wysiwygEditorsList } from '../../../../../stores/editor.store'
  import { CustomSlideExtensionProps } from '../../../../../extensions/tiptap/CustomSlideExtension/utils/common.utils'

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

  const transitions = [
    { id: null, label: $_('None'), swatch: '#1f2937' },
    { id: 'fade', label: $_('Fade'), swatch: '#3b82f6' },
    { id: 'push', label: $_('Push'), swatch: '#10b981' },
    { id: 'wipe', label: $_('Wipe'), swatch: '#f59e0b' },
    { id: 'split', label: $_('Split'), swatch: '#f43f5e' },
    { id: 'zoom', label: $_('Zoom'), swatch: '#8b5cf6' }
  ]

  const setTransition = (id: string | null) => {
    GenericFormatingEditorCommands.setSlideTransition(id)
    _activeTransition = id
  }

  let _speed = $state('0.50')
  let _autoInterval = $state('0.00')
  let _autoEnabled = $state(false)
  let _clickToChange = $state(true)
  let _activeTransition: string | null = $state(null)

  const resolveActiveSlideAttrs = () => {
    const active = _$_wysiwygEditorsList.getActiveEntry?.()
    const editor = active?.editor
    if (!editor) return null
    const { selection } = editor.state
    if (
      selection instanceof NodeSelection &&
      selection.node.type.name === CustomSlideExtensionProps.name
    ) {
      return selection.node.attrs
    }
    // const { $from } = selection
    const from = selection.$from
    for (let depth = from.depth; depth > 0; depth--) {
      const node = from.node(depth)
      if (node.type.name === CustomSlideExtensionProps.name) return node.attrs
    }
    return null
  }

  const refreshState = () => {
    const attrs = resolveActiveSlideAttrs()
    if (!attrs) return
    _activeTransition = attrs.transition ?? null
    _speed = String(attrs.transitionDuration ?? 0.6)
    _autoEnabled = attrs.transitionAdvance === 'after'
    _clickToChange = attrs.transitionAdvance !== 'after'
    _autoInterval = String(attrs.transitionAdvanceAfter ?? 0)
  }

  let _unsub: (() => void) | null = null
  onMount(() => {
    refreshState()
    _unsub = _$_wysiwygEditorsList.subscribe(() => refreshState())
  })
  onDestroy(() => {
    _unsub?.()
  })

  const applySpeed = () => {
    const value = Number(_speed)
    if (!Number.isFinite(value)) return
    GenericFormatingEditorCommands.setSlideTransitionDuration(Math.max(0, value))
  }

  const applyAutoInterval = () => {
    const value = Number(_autoInterval)
    if (!Number.isFinite(value)) return
    GenericFormatingEditorCommands.setSlideAdvance('after')
    GenericFormatingEditorCommands.setSlideAdvanceAfter(Math.max(0, value))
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
      items: [makeItem('TransitionPreview')].filter(Boolean)
    },
    {
      id: 'effect-select',
      items: [makeItem('TransitionEffectOptionsSelect', { __class: 'editor-select' })].filter(
        Boolean
      )
    },
    {
      id: 'timing',
      items: [
        makeItem('TransitionSoundSelect', { __class: 'editor-select' }),
        makeItem('TransitionDurationSelect', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'advance',
      items: [
        makeItem('TransitionAdvanceSelect', { __class: 'editor-select' }),
        makeItem('TransitionApplyAll')
      ].filter(Boolean)
    }
  ]
</script>

<RibbonScroller>
  <RibbonGroup label="Transitions">
    <div class="rb-gallery">
      {#each transitions as transition (transition.id)}
        <button
          type="button"
          class:active={_activeTransition === transition.id}
          title={transition.label}
          on:click={() => setTransition(transition.id)}
        >
          <span
            class="sample"
            style={`background:linear-gradient(100deg, var(--color-base-300) 45%, ${transition.swatch} 55%)`}
          ></span>
          <span>{transition.label}</span>
        </button>
      {/each}
    </div>
  </RibbonGroup>
  {#each sections as section (section.id)}
    {#if section.id === 'timing'}
      <RibbonGroup items={section.items} {compact}>
        <div class="rb-fields">
          <label class="rb-field">
            <span>{$_('Speed')}</span>
            <input type="number" step="0.01" min="0" bind:value={_speed} on:change={applySpeed} />
            <span class="rb-unit">s</span>
          </label>
        </div>
      </RibbonGroup>
    {:else if section.id === 'advance'}
      <RibbonGroup items={[GenericFormattingComponentMap.TransitionApplyAll]} {compact}>
        <div class="rb-fields">
          <label>
            <input
              type="checkbox"
              bind:checked={_clickToChange}
              on:change={() => {
                if (_clickToChange) GenericFormatingEditorCommands.setSlideAdvance('click')
              }}
            />
            <span>{$_('Click to change slides')}</span>
          </label>
          <div class="rb-field">
            <label>
              <input
                type="checkbox"
                bind:checked={_autoEnabled}
                on:change={() => {
                  if (_autoEnabled) applyAutoInterval()
                }}
              />
              <span>{$_('Auto interval')}</span>
            </label>
            <input
              type="number"
              step="0.1"
              min="0"
              aria-label={$_('Auto interval')}
              bind:value={_autoInterval}
              on:change={applyAutoInterval}
            />
            <span class="rb-unit">s</span>
          </div>
        </div>
      </RibbonGroup>
    {:else}
      <RibbonGroup items={section.items} {compact} />
    {/if}
  {/each}
</RibbonScroller>

<style>
  .sample {
    width: 38px;
    height: 22px;
    border: 1px solid var(--rb-line);
    border-radius: 3px;
  }
</style>
