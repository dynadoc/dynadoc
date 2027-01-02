<script lang="ts">
  /** To read a text again with others: spelling, comments, tracked changes, versions. */
  import { onDestroy } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import GenericRibbon from '../GenericRibbon.svelte'
  import type { Group, Item } from '../utils/utils'
  import { GenericFormattingComponentMap } from '../../../../common/actions/formatting'
  import { _$_wysiwygEditorsList } from '../../../../../stores/editor.store'
  import { _$_ribbonContext } from '../../../../../stores/ribbon.store'
  import { _$_isSpelling } from '../../../../../stores/spelling.store'
  import { reviewedEditor } from '../../../../../services/review'
  import { createExcelItemSafe } from '../excel/utils/excelRibbonUtils'

  const _ = (key: string): string => key

  const _shown = _$_wysiwygEditorsList.getActive()
  let _isTracking = $state(false)

  // It is turned on from the mode bar and the side panel too.
  let _editor: Editor | null = null
  const read = (): void => void (_isTracking = Boolean(_editor?.storage.review?.enabled))
  $effect(() => {
    void $_shown
    _editor?.off('transaction', read)
    _editor = reviewedEditor()
    _editor?.on('transaction', read)
    read()
  })
  onDestroy(() => _editor?.off('transaction', read))

  const tool = (key: keyof typeof GenericFormattingComponentMap, isOn = false): Item => {
    const { component, props } = GenericFormattingComponentMap[key]
    return {
      id: String(key),
      body: { component, props: { ...props, ...(isOn && { __class: 'active' }) } }
    }
  }

  const _groups: Group[] = $derived([
    {
      id: 'proofing',
      title: _('Proofing'),
      items: [
        tool('SpellingSelect', $_$_isSpelling),
        tool('WordCountSelect'),
        tool('AccessibilitySelect'),
        tool('ReadAloudSelect')
      ]
    },
    {
      id: 'comments',
      title: _('Comments'),
      items: [
        tool('CommentSelect'),
        tool('CommentDismissSelect'),
        tool('CommentPreviousSelect'),
        tool('CommentNextSelect')
      ]
    },
    {
      id: 'tracking',
      title: _('Tracking'),
      items: [
        tool('TrackChangesSelect', _isTracking),
        tool('ReviewShowMarkupSelect'),
        tool('ReviewPaneSelect')
      ]
    },
    {
      id: 'changes',
      title: _('Changes'),
      items: [
        tool('AcceptRevisionSelect'),
        tool('RejectRevisionSelect'),
        tool('PreviousRevisionSelect'),
        tool('NextRevisionSelect')
      ]
    },
    { id: 'compare', title: _('Compare'), items: [tool('ReviewCompareSelect')] },
    { id: 'protect', title: _('Protect'), items: [tool('RestrictEditing')] },
    { id: 'language', title: _('Language'), items: [tool('TranslateSelect')] }
  ])

  const sheetGroups: Group[] = [
    {
      id: 'sheet-proofing',
      title: 'Proofing',
      items: [createExcelItemSafe('Spelling'), createExcelItemSafe('Accessibility')].filter(Boolean)
    },
    {
      id: 'sheet-protect',
      title: 'Protect',
      items: [createExcelItemSafe('ProtectSheet'), createExcelItemSafe('AllowEditRanges')].filter(
        Boolean
      )
    },
    {
      id: 'sheet-insights',
      title: 'Insights',
      items: [createExcelItemSafe('SmartLookup'), createExcelItemSafe('Insights')].filter(Boolean)
    }
  ].filter((group) => group.items.length)
</script>

<GenericRibbon __groups={$_$_ribbonContext.inSheet ? sheetGroups : _groups} />
