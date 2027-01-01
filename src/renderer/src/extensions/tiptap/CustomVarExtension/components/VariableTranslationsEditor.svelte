<script lang="ts">
  import { _ } from 'svelte-i18n'
  import LanguageSelect from './LanguageSelect.svelte'
  import TiptapModalEditor from './TiptapModalEditor.svelte'
  import { getTranslationLanguageName } from '../../CustomTranslationExtension/utils/utils'
  import type { VariableTranslations } from '../utils/variableLanguage.utils'

  // "Values per language" of a text or rich text variable: its default value,
  // then one row per language. The owner keeps the values: `onChange` gets
  // them all after each edit.
  let {
    translations = {},
    defaultValue = '',
    isRichText = false,
    offered = [],
    onChange = () => {}
  }: {
    translations?: VariableTranslations
    defaultValue?: string
    isRichText?: boolean
    offered?: string[]
    onChange?: (translations: VariableTranslations) => void
  } = $props()

  // Languages picked here that have no value yet: an empty value is not kept.
  let added = $state<string[]>([])
  let editingRichText = $state<string | null>(null)
  let tags = $derived([...new Set([...Object.keys(translations || {}), ...added])])

  const plainText = (html: string): string =>
    new DOMParser().parseFromString(html || '', 'text/html').body.textContent || ''

  function setValue(tag: string, value: string): void {
    if (!added.includes(tag)) added = [...added, tag]
    onChange({ ...translations, [tag]: value })
  }

  function removeLanguage(tag: string): void {
    added = added.filter((item) => item !== tag)
    const next = { ...translations }
    delete next[tag]
    onChange(next)
  }
</script>

<div
  class="flex flex-col gap-1.5 rounded-sm border border-[var(--line)] bg-base-200 p-2 text-[11px] text-base-content"
  role="group"
  aria-label={$_('Values per language')}
>
  <span class="text-[10px] font-bold uppercase opacity-60">{$_('Values per language')}</span>

  <div class="flex items-center gap-2">
    <span class="w-24 shrink-0 truncate opacity-60">{$_('Default value')}</span>
    <bdi class="min-w-0 flex-1 truncate px-1.5 opacity-80">
      {isRichText ? plainText(defaultValue) : defaultValue}
    </bdi>
  </div>

  {#each tags as tag (tag)}
    {@const name = getTranslationLanguageName(tag)}
    <div class="flex items-center gap-2">
      <span class="w-24 shrink-0 truncate" title="{name} ({tag})">{name} ({tag})</span>
      {#if isRichText}
        <button
          type="button"
          class="min-w-0 flex-1 truncate rounded-sm border border-[var(--fieldline)] bg-base-100 px-1.5 py-1 text-start hover:border-primary"
          aria-label={$_('Value in {language}', { values: { language: name } })}
          onclick={() => (editingRichText = tag)}
        >
          {plainText(translations?.[tag] ?? '') || $_('Edit Text')}
        </button>
      {:else}
        <input
          type="text"
          dir="auto"
          class="min-w-0 flex-1 rounded-sm border border-[var(--fieldline)] bg-base-100 px-1.5 py-1 outline-none focus:border-primary"
          aria-label={$_('Value in {language}', { values: { language: name } })}
          value={translations?.[tag] ?? ''}
          onchange={(event) => setValue(tag, event.currentTarget.value.trim())}
        />
      {/if}
      <button
        type="button"
        class="shrink-0 rounded-sm p-1 opacity-60 hover:opacity-100 hover:text-error"
        aria-label={$_('Remove the value in {language}', { values: { language: name } })}
        onclick={() => removeLanguage(tag)}
      >
        <i class="ph-light ph-x"></i>
      </button>
    </div>
  {/each}

  <LanguageSelect
    {offered}
    exclude={tags}
    label={$_('Add a language')}
    emptyLabel={$_('Add a language…')}
    onSelect={(tag) => {
      if (tag) added = [...added, tag]
    }}
  />
  <p class="text-[10px] leading-snug opacity-60">
    {$_('Formulas and spreadsheet cells always use the default value.')}
  </p>
</div>

{#if editingRichText}
  {@const tag = editingRichText}
  <TiptapModalEditor
    open={true}
    initialContent={translations?.[tag] || defaultValue}
    onSave={(html: string) => setValue(tag, html)}
    onCancel={() => (editingRichText = null)}
  />
{/if}
