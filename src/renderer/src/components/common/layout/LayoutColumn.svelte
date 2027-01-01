<script lang="ts">
  import { isLong, toolSize } from './toolSize'

  let { __label = '', __description = '', __disabled = false, __onClick = undefined } = $props()

  const _size = toolSize()
</script>

<div class="rb-tool rb-{_size}" class:is-disabled={__disabled}>
  <button type="button" title={__description || __label} disabled={__disabled} onclick={__onClick}>
    <span class="rb-icon"><slot name="icon" /></span>
    {#if _size !== 'small'}<span class="rb-label" class:is-long={isLong(__label)}>
        <slot name="label" />
      </span>{/if}
  </button>
</div>
