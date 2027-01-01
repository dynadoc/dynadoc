<script lang="ts">
  import { _ } from 'svelte-i18n'
  let { checked = $bindable(false), label = '', disabled = false } = $props()
</script>

<label class="switch {disabled ? 'disabled' : ''}">
  <input type="checkbox" bind:checked {disabled} />
  <span class="track">
    <span class="thumb"></span>
  </span>
  {#if label}
    <span class="switch-label">{label}</span>
  {/if}
</label>

<style>
  /* Not `.toggle` / `.label`: daisyUI draws its own switch on those names. */
  .switch {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }

  .switch.disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  input {
    display: none;
  }

  .track {
    width: 42px;
    height: 22px;
    border-radius: 999px;
    background: var(--hover);
    position: relative;
    transition: background 0.2s ease;
    border: 1px solid var(--fieldline);
  }

  .thumb {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: #f4f4f4;
    position: absolute;
    top: 1px;
    left: 2px;
    transition:
      transform 0.2s ease,
      background 0.2s ease;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
  }

  input:checked + .track {
    background: var(--accent);
    border-color: color-mix(in srgb, var(--accent) 60%, transparent);
  }

  input:checked + .track .thumb {
    transform: translateX(20px);
    background: #ffffff;
  }

  .switch-label {
    font-size: 11px;
    color: var(--inert);
  }
</style>
