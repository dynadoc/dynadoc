<script lang="ts">
  import RibbonGroup from '../RibbonGroup.svelte'
  import RibbonScroller from '../RibbonScroller.svelte'
  import { get } from 'svelte/store'
  import { _ as base_ } from 'svelte-i18n'
  import {
    GenericFormatingEditorCommands,
    GenericFormattingComponentMap
  } from '../../../../common/actions/formatting'
  import { _$_activeDocKind } from '../../../../../stores/docKind.store'
  import { SLIDE_THEMES } from '../../../../../extensions/tiptap/CustomSlideExtension/utils/slideDesign'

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

  const t = get(base_)

  const themes = [
    {
      id: 'neutral',
      label: t('Theme Neutral'),
      swatches: ['#2f2f2f', '#6b7280', '#e5e7eb']
    },
    {
      id: 'blue',
      label: t('Theme Blue'),
      swatches: ['#1f4e79', '#2563eb', '#dbeafe']
    },
    {
      id: 'emerald',
      label: t('Theme Emerald'),
      swatches: ['#1b5e20', '#10b981', '#d1fae5']
    },
    {
      id: 'rose',
      label: t('Theme Rose'),
      swatches: ['#7a1e3a', '#e11d48', '#ffe4e6']
    }
  ]

  // A presentation shows its slide themes (background, fonts, accent) instead.
  const slideThemes = SLIDE_THEMES.map((theme) => ({
    id: theme.id,
    label: theme.name,
    swatches: [theme.accent, theme.accent, theme.background]
  }))
  const isDeck = $derived($_$_activeDocKind === 'slides')
  const shownThemes = $derived(isDeck ? slideThemes : themes)

  const previewTheme = (id?: string) => {
    if (isDeck) return
    GenericFormatingEditorCommands.previewDocumentTheme(id)
  }

  const applyTheme = (id: string) => {
    if (isDeck) {
      GenericFormatingEditorCommands.setSlideTheme(id)
      return
    }
    GenericFormatingEditorCommands.setDocumentTheme(id)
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
      id: 'theme-actions',
      items: [
        makeItem('ColorSchemeSelect', { __class: 'editor-select' }),
        makeItem('BackgroundSelect', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'page-setup',
      items: [
        makeItem('SlideLayoutSelect', { __class: 'editor-select' }),
        makeItem('SlideSizeSelect', { __class: 'editor-select' }),
        makeItem('SlideMasterSelect', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'dynadoc',
      items: [
        makeItem('DesignSelect'),
        makeItem('GallerySelect'),
        makeItem('VisualEffectsSelect')
      ].filter(Boolean)
    }
  ]
</script>

<RibbonScroller>
  <RibbonGroup label="Themes">
    <div class="rb-gallery">
      {#each shownThemes as theme (theme.id)}
        <button
          type="button"
          onmouseenter={() => previewTheme(theme.id)}
          onmouseleave={() => previewTheme()}
          onclick={() => applyTheme(theme.id)}
          title={theme.label}
        >
          <span class="letters" style={`color:${theme.swatches[0]}`}>Aa</span>
          <span class="swatches">
            {#each theme.swatches as swatch}
              <span style={`background:${swatch}`}></span>
            {/each}
          </span>
        </button>
      {/each}
    </div>
  </RibbonGroup>
  {#each sections as section (section.id)}
    <RibbonGroup items={section.items} {compact} />
  {/each}
</RibbonScroller>

<style>
  .letters {
    font-size: 18px;
    font-weight: 600;
    line-height: 1.1;
  }
  .swatches {
    display: flex;
  }
  .swatches span {
    width: 9px;
    height: 7px;
  }
</style>
