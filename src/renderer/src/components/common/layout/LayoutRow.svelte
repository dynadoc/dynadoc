<script lang="ts">
  let { __label = '', __description = '', __disabled = false, __onClick = undefined } = $props()
</script>

<div class="rb-tool rb-row" class:is-disabled={__disabled}>
  <button type="button" title={__description || __label} disabled={__disabled} onclick={__onClick}>
    <span class="rb-icon"><slot name="icon" /></span>
    <span class="rb-label"><slot name="label" /></span>
  </button>
</div>
