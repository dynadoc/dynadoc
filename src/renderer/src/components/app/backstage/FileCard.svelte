<!-- One thing that can be done, with the reason when it cannot be done now. -->
<script lang="ts">
  let {
    icon,
    title,
    text = '',
    tile = 'var(--accent-text)',
    tint = 'var(--accent-soft)',
    reason = '',
    onclick
  }: {
    icon: string
    title: string
    text?: string
    tile?: string
    tint?: string
    /** Why it cannot be used now; empty when it can. */
    reason?: string
    onclick: () => void
  } = $props()
</script>

<button type="button" class="file-card" disabled={!!reason} {onclick}>
  <span class="tile" style:color={tile} style:background={tint}>
    <i class="ph-light ph-{icon}" aria-hidden="true"></i>
  </span>
  <span class="words">
    <span class="title">{title}</span>
    {#if reason || text}<span class="text">{reason || text}</span>{/if}
  </span>
</button>

<style>
  .file-card {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    min-height: 62px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--panel);
    color: var(--text);
    text-align: left;
  }
  .file-card:hover:not(:disabled) {
    border-color: var(--accent);
    background: var(--hover);
  }
  .file-card:disabled {
    cursor: not-allowed;
  }
  .file-card:disabled .tile,
  .file-card:disabled .title {
    opacity: 0.45;
  }
  .tile {
    display: grid;
    place-items: center;
    flex: none;
    width: 38px;
    height: 38px;
    border-radius: 9px;
    font-size: 20px;
  }
  .words {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .title {
    font-size: 13px;
    font-weight: 600;
  }
  .text {
    color: var(--muted);
    font-size: 12px;
    line-height: 1.35;
  }
</style>
