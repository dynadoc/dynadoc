<script lang="ts">
  import { _ } from 'svelte-i18n'
  import {
    getTranslationLanguageName,
    getTranslationLanguages
  } from '../../CustomTranslationExtension/utils/utils'

  // A language picker, with the document's own languages offered first.
  let {
    value = '',
    offered = [],
    exclude = [],
    emptyLabel = '',
    label = '',
    onSelect = () => {}
  }: {
    value?: string
    offered?: string[]
    exclude?: string[]
    emptyLabel?: string
    label?: string
    onSelect?: (tag: string) => void
  } = $props()

  const languages = getTranslationLanguages()
  const optionLabel = (tag: string): string => `${getTranslationLanguageName(tag)} (${tag})`

  let first = $derived([...new Set(offered)].filter((tag) => tag && !exclude.includes(tag)))
  let others = $derived(
    languages.filter(({ code }) => !first.includes(code) && !exclude.includes(code))
  )
  // A tag set elsewhere (a file name, another tool) may not be in the list.
  let isListed = $derived(
    !value || first.includes(value) || others.some(({ code }) => code === value)
  )
</script>

<select
  class="w-full min-w-0 bg-base-100 text-base-content border border-[var(--fieldline)] rounded-sm px-1.5 py-1 text-[11px] outline-none focus:border-primary"
  aria-label={label}
  {value}
  onchange={(event) => {
    const select = event.currentTarget
    const tag = select.value
    // Shows the current value again; the owner moves it if it takes the choice.
    select.value = value
    onSelect(tag)
  }}
>
  <option value="">{emptyLabel}</option>
  {#if !isListed}
    <option {value}>{optionLabel(value)}</option>
  {/if}
  {#if first.length}
    <optgroup label={$_('Languages of this document')}>
      {#each first as tag (tag)}
        <option value={tag}>{optionLabel(tag)}</option>
      {/each}
    </optgroup>
  {/if}
  <optgroup label={$_('All languages')}>
    {#each others as { code, name } (code)}
      <option value={code}>{name} ({code})</option>
    {/each}
  </optgroup>
</select>
