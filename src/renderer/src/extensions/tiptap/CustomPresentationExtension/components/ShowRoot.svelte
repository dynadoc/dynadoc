<script lang="ts">
  import { goOn, isShowRunning, show } from '../store/show.store'
  import { isShowInline } from '../show/controller'
  import AudienceView from './AudienceView.svelte'
  import PresenterView from './PresenterView.svelte'

  // A page can ask for the next one by itself.
  const _index = $derived($show?.index ?? 0)
  const _step = $derived($show?.step ?? 0)
  const _wait = $derived($show?.source.pages[_index]?.advanceAfter)
  $effect(() => {
    if (!_wait || $show?.blank || [_index, _step].some((n) => n < 0)) return undefined
    const timer = setTimeout(goOn, _wait * 1000)
    return () => clearTimeout(timer)
  })
</script>

{#if $isShowRunning}
  {#if $isShowInline}
    <AudienceView inline />
  {:else}
    <PresenterView />
  {/if}
{/if}
