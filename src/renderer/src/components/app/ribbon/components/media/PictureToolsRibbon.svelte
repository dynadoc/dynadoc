<script lang="ts">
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

  let _imgWidth = $state('')
  let _imgHeight = $state('')
  let _lockAspect = $state(true)
  let _ratio = $state<number | null>(null)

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
      id: 'change',
      items: [
        makeItem('ChangePictureSelect'),
        makeItem('AddPictureSelect'),
        makeItem('PictureCrop'),
        makeItem('PicturePreview')
      ].filter(Boolean)
    },
    {
      id: 'adjust',
      items: [
        makeItem('PictureTransparentColor'),
        makeItem('ImageColorSelect', { __class: 'editor-select' }),
        makeItem('ImageEffectsSelect', { __class: 'editor-select' }),
        makeItem('PictureBorderSelect', { __class: 'editor-select' }),
        makeItem('PictureRotateSelect', { __class: 'editor-select' }),
        makeItem('ImageReset')
      ].filter(Boolean)
    },
    {
      id: 'arrange',
      items: [
        makeItem('PictureWrapSelect', { __class: 'editor-select' }),
        makeItem('PictureAlignSelect', { __class: 'editor-select' }),
        makeItem('PictureGroupSelect', { __class: 'editor-select' }),
        makeItem('PictureBringForwardSelect', { __class: 'editor-select' }),
        makeItem('PictureSendBackwardSelect', { __class: 'editor-select' }),
        makeItem('PictureSelectionPane')
      ].filter(Boolean)
    },
    {
      id: 'settings',
      items: [
        makeItem('PictureSettingsSelect', { __class: 'editor-select' }),
        makeItem('PictureCompress')
      ].filter(Boolean)
    }
  ]

  const updateWidth = () => {
    const width = Number(_imgWidth)
    if (!width) return
    if (_lockAspect && _ratio) {
      const nextHeight = Math.max(1, Number((width / _ratio).toFixed(2)))
      _imgHeight = `${nextHeight}`
      GenericFormatingEditorCommands.setImageSize(width, nextHeight)
      return
    }
    if (_imgHeight) {
      const h = Number(_imgHeight)
      if (width && h) _ratio = width / h
    }
    GenericFormatingEditorCommands.setImageSize(width, undefined)
  }

  const updateHeight = () => {
    const height = Number(_imgHeight)
    if (!height) return
    if (_lockAspect && _ratio) {
      const nextWidth = Math.max(1, Number((height * _ratio).toFixed(2)))
      _imgWidth = `${nextWidth}`
      GenericFormatingEditorCommands.setImageSize(nextWidth, height)
      return
    }
    if (_imgWidth) {
      const w = Number(_imgWidth)
      if (w && height) _ratio = w / height
    }
    GenericFormatingEditorCommands.setImageSize(undefined, height)
  }
</script>

<RibbonScroller>
  {#each sections as section (section.id)}
    <RibbonGroup items={section.items} {compact} />
    {#if section.id === 'change'}
      <RibbonGroup label="Size">
        <div class="rb-fields" style="--rb-field-name: 40px">
          <label class="rb-field">
            <span>{$translate('Width')}</span>
            <input type="number" step="1" min="1" bind:value={_imgWidth} on:change={updateWidth} />
            <span class="rb-unit">in</span>
          </label>
          <label class="rb-field">
            <span>{$translate('Height')}</span>
            <input
              type="number"
              step="1"
              min="1"
              bind:value={_imgHeight}
              on:change={updateHeight}
            />
            <span class="rb-unit">in</span>
          </label>
          <label>
            <input
              type="checkbox"
              bind:checked={_lockAspect}
              on:change={() => GenericFormatingEditorCommands.setImageLockAspectRatio(_lockAspect)}
            />
            <span>{$translate('Lock Aspect Ratio')}</span>
          </label>
          <button
            type="button"
            class="rb-push"
            on:click={() => GenericFormatingEditorCommands.resetImageSize()}
          >
            {$translate('Reset Size')}
          </button>
        </div>
      </RibbonGroup>
    {/if}
  {/each}
</RibbonScroller>
