<script lang="ts">
  import { _ } from 'svelte-i18n'
  let { value = $bindable(''), options = [], disabled = false } = $props()
</script>

<div class="select-wrapper">
  <select bind:value {disabled}>
    {#each options as option}
      <option value={option}>{option}</option>
    {/each}
  </select>
</div>

<style>
  .select-wrapper {
    position: relative;
    display: inline-flex;
    align-items: center;
  }

  select {
    appearance: none;
    background-color: var(--field);
    border: 1px solid var(--fieldline);
    color: var(--text);
    font-size: 12px;
    padding: 6px 28px 6px 10px;
    border-radius: 6px;
    min-width: 140px;
  }

  select:focus {
    outline: none;
    border-color: color-mix(in srgb, var(--accent) 80%, transparent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 15%, transparent);
  }
</style>
