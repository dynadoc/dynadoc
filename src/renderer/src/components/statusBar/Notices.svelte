<script lang="ts">
  /** The bell: the messages that were shown for a moment, to read them again. */
  import { onDestroy, untrack } from 'svelte'
  import { _ } from 'svelte-i18n'
  import { useToasterState } from 'svelte-hot-french-toast'
  import StatusPopover from './StatusPopover.svelte'
  import {
    _$_notices,
    _$_unreadNotices,
    addNotice,
    clearNotices,
    type Notice
  } from '../../stores/notices.store'

  const _toaster = useToasterState()
  const _seen = new Set<string>()
  let _now = $state(Date.now())

  $effect(() => {
    for (const { id, type, message, createdAt } of _toaster.toasts) {
      // A wait is no message yet, and a part of the screen cannot be kept.
      if (type === 'loading' || typeof message !== 'string' || !message) continue
      const key = `${id} ${type} ${message}`
      if (_seen.has(key)) continue
      _seen.add(key)
      const kind: Notice['kind'] = type === 'success' || type === 'error' ? type : 'info'
      untrack(() => addNotice({ id, text: message, kind, at: createdAt }))
    }
  })

  const ICONS = { success: 'ph-check-circle', error: 'ph-warning-circle', info: 'ph-info' }
  const time = (at: number): string =>
    new Intl.DateTimeFormat(undefined, {
      timeStyle: 'short',
      ...(_now - at > 86_400_000 ? { dateStyle: 'short' } : {})
    } as Intl.DateTimeFormatOptions).format(at)

  onDestroy(() => _seen.clear())
</script>

<StatusPopover
  label={$_('Notifications')}
  onOpen={() => {
    _now = Date.now()
    _$_unreadNotices.set(0)
  }}
>
  {#snippet button()}
    <i class="ph-bold ph-bell-simple"></i>
    {#if $_$_unreadNotices}<span class="unread"></span>{/if}
  {/snippet}
  {#snippet children()}
    {#if $_$_notices.length}
      <div class="head">
        <b>{$_('Notifications')}</b>
        <button type="button" onclick={clearNotices}>{$_('Clear all')}</button>
      </div>
      <ul>
        {#each $_$_notices as { id, text, kind, at } (id)}
          <li>
            <i class="ph-bold {ICONS[kind]} is-{kind}"></i>
            <span>{text}</span>
            <time>{time(at)}</time>
          </li>
        {/each}
      </ul>
    {:else}
      <p>{$_('No notifications')}</p>
    {/if}
  {/snippet}
</StatusPopover>

<style>
  .unread {
    position: absolute;
    top: 6px;
    right: 7px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent);
  }
  .head {
    display: flex;
    justify-content: space-between;
    gap: 24px;
    padding: 6px 8px;
  }
  .head button {
    color: var(--accent-text);
  }
  li {
    display: grid;
    grid-template-columns: auto 1fr auto;
    gap: 8px;
    padding: 6px 8px;
    border-top: 1px solid var(--line);
  }
  li span {
    overflow-wrap: anywhere;
  }
  time,
  p {
    color: var(--muted);
  }
  p {
    padding: 8px;
  }
  .is-success {
    color: var(--accent-text);
  }
  .is-error {
    color: #e0483d;
  }
</style>
