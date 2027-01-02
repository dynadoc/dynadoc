<script lang="ts">
  /** The size of the page on the screen. */
  import { _ } from 'svelte-i18n'
  import OptionsDialog from '../common/modal/OptionsDialog.svelte'
  import DialogButtons from '../common/actions/formatting/table/DialogButtons.svelte'
  import { activeZoom } from '../app/editor/components/display/zoomControlsRegistry'
  import { _$_isZoomDialog } from '../../stores/documentView.store'
  import { zoomTo } from '../../services/view/documentView'

  const MIN = 10
  const MAX = 400
  const PRESETS = [200, 150, 100, 75, 50]

  let _percent = $state(Math.round(activeZoom()?.get() ?? 100))
  let _fit = $state<'width' | 'page' | null>(null)

  const close = (): void => _$_isZoomDialog.set(false)
  function apply(): void {
    if (!_fit && !Number.isFinite(_percent)) return
    zoomTo(_fit ?? Math.min(MAX, Math.max(MIN, _percent)))
    close()
  }
</script>

<OptionsDialog title={$_('Zoom')} size="narrow" onClose={close} onEnter={apply}>
  <div class="ld-body ld-form">
    <div class="choices" role="group" aria-label={$_('Zoom')}>
      {#each PRESETS as preset (preset)}
        <button
          type="button"
          aria-pressed={!_fit && _percent === preset}
          onclick={() => {
            _fit = null
            _percent = preset
          }}
        >
          {preset}%
        </button>
      {/each}
      <button type="button" aria-pressed={_fit === 'width'} onclick={() => (_fit = 'width')}>
        {$_('Page Width')}
      </button>
      <button type="button" aria-pressed={_fit === 'page'} onclick={() => (_fit = 'page')}>
        {$_('One Page')}
      </button>
    </div>
    <label>
      {$_('Percent')}
      <input
        type="number"
        min={MIN}
        max={MAX}
        bind:value={_percent}
        oninput={() => (_fit = null)}
      />
    </label>
  </div>
  <DialogButtons onApply={apply} onClose={close} />
</OptionsDialog>

<style>
  .choices {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 6px;
  }
  .choices button {
    padding: 6px 10px;
    border: 1px solid var(--rb-line);
    border-radius: 6px;
  }
  .choices button[aria-pressed='true'] {
    border-color: var(--color-primary);
    background: var(--rb-press);
  }
  label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 12px;
  }
</style>
