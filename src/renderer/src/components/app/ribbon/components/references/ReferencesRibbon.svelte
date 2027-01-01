<script lang="ts">
  const _ = (key: string) => key

  import RibbonGroup from '../RibbonGroup.svelte'
  import RibbonScroller from '../RibbonScroller.svelte'
  import { GenericFormattingComponentMap } from '../../../../common/actions/formatting'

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

  const groups: ToolGroup[] = [
    {
      id: 'toc',
      label: _('Table of Contents'),
      items: [
        makeItem('TableOfContentsSelect', { __class: 'editor-select' }),
        makeItem('UpdateTableOfContents'),
        makeItem('TableOfContentsLevels', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'footnotes',
      label: _('Footnotes'),
      items: [
        makeItem('NoteSelect', { __class: 'editor-select', __label: _('Insert Footnote') }),
        makeItem('PreviousFootnoteSelect', { __class: 'editor-select' }),
        makeItem('NextFootnoteSelect', { __class: 'editor-select' }),
        makeItem('NoteAddSelect', { __class: 'editor-select', __label: _('Insert Endnote') }),
        makeItem('PreviousEndnoteSelect', { __class: 'editor-select' }),
        makeItem('NextEndnoteSelect', { __class: 'editor-select' }),
        makeItem('FootnoteSeparatorSelect', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'captions',
      label: _('Captions'),
      items: [
        makeItem('CaptionSelect', { __class: 'editor-select' }),
        makeItem('InsertTableOfFigures'),
        makeItem('CrossReferenceSelect', { __class: 'editor-select' })
      ].filter(Boolean)
    },
    {
      id: 'index',
      label: _('Index'),
      items: [
        makeItem('MarkEntrySelect', { __class: 'editor-select' }),
        makeItem('InsertIndexSelect', { __class: 'editor-select' }),
        makeItem('UpdateIndexSelect')
      ].filter(Boolean)
    },
    {
      id: 'mail',
      label: _('Mail Merge'),
      items: [makeItem('MailMergeSelect')].filter(Boolean)
    },
    {
      id: 'settings',
      label: _('Settings'),
      items: [makeItem('ReferencesSettingsSelect', { __class: 'editor-select' })].filter(Boolean)
    }
  ]
</script>

<RibbonScroller>
  {#each groups as group (group.id)}
    <RibbonGroup label={group.label} items={group.items} {compact} />
  {/each}
</RibbonScroller>
