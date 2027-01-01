<script lang="ts">
  /** The list of the formats of a page number. */
  import { _ } from 'svelte-i18n'
  import {
    formatExample,
    PAGE_NUMBER_FORMATS,
    type PageNumberLook
  } from '../../../../../extensions/tiptap/CustomPaginationExtension/pageNumbers'
  import { withFormat } from './pageNumberActions'

  let { look = $bindable() }: { look: PageNumberLook } = $props()
</script>

<select
  aria-label={$_('Format')}
  value={look.format}
  onchange={(event) => (look = withFormat(look, event.currentTarget.value))}
>
  {#each PAGE_NUMBER_FORMATS as format (format.id)}
    <option value={format.id}>
      {formatExample(format, format.id === look.format && look.text ? look.text : $_(format.text))}
    </option>
  {/each}
</select>

<style>
  select {
    flex: 1;
  }
</style>
