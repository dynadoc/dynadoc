<script lang="ts">
  let { __disabled = false, __description = '', __onClick = undefined } = $props()
</script>

<div class="rb-tool rb-small" class:is-disabled={__disabled}>
  <button type="button" title={__description} disabled={__disabled} onclick={__onClick}>
    <span class="rb-icon"><slot name="icon" /></span>
  </button>
</div>
