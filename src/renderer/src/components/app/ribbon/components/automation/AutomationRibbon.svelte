<script lang="ts">
  /** What only dynadoc has, in one place. */
  import GenericRibbon from '../GenericRibbon.svelte'
  import type { Group, Item } from '../utils/utils'
  import { GenericFormattingComponentMap } from '../../../../common/actions/formatting'
  import { _$_isReaderPreview } from '../../../../../stores/documentView.store'
  import { _$_activeDocKind } from '../../../../../stores/docKind.store'

  const _ = (key: string): string => key

  const tool = (
    key: keyof typeof GenericFormattingComponentMap,
    icon?: string,
    label?: string,
    isOn = false
  ): Item => {
    const { component, props } = GenericFormattingComponentMap[key]
    const own = {
      ...(icon && { __icon: `<i class="ph-light ${icon}" style="font-size: 20px"></i>` }),
      ...(label && { __label: label }),
      ...(isOn && { __class: 'active' })
    }
    return { id: key, body: { component, props: { ...props, ...own } } }
  }

  // These work on the text of a page, which a sheet or a design does not have.
  const _isText = $derived(!['sheets', 'design', 'pdf'].includes($_$_activeDocKind ?? ''))

  const _groups: Group[] = $derived([
    {
      id: 'variables',
      title: _('Variables'),
      accent: true,
      items: [tool('VariableSelect'), tool('VariablesPane')]
    },
    ...(_isText
      ? [
          {
            id: 'protection',
            title: _('Protection'),
            accent: true,
            items: [tool('SecuredContent'), tool('RestrictEditing')]
          },
          {
            id: 'visibility',
            title: _('Visibility'),
            accent: true,
            items: [
              tool('ProgrammingStyleComment'),
              tool('ConditionalText'),
              tool('ReaderPreview', undefined, undefined, $_$_isReaderPreview)
            ]
          },
          { id: 'limits', title: _('Limits'), accent: true, items: [tool('DocumentLimits')] }
        ]
      : []),
    {
      id: 'ai',
      title: _('AI Assistant'),
      accent: true,
      items: [
        tool('GenerateWithAI', 'ph-sparkle', _('AI')),
        tool('DummyContentGenerator', 'ph-text-align-left'),
        tool('TranslateSelect', 'ph-translate', _('Translate'))
      ]
    }
  ])
</script>

<GenericRibbon __groups={_groups} />
