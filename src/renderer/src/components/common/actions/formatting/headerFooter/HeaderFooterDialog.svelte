<script lang="ts">
  /** "Header and Footer Options": which pages differ, and the distances. */
  import { _ } from 'svelte-i18n'
  import {
    DEFAULT_DISTANCE,
    type HeadersFooters
  } from '../../../../../extensions/tiptap/CustomPaginationExtension/headersFooters'
  import { edgeDistance } from '../../../../../extensions/tiptap/CustomPaginationExtension/edgeDrawing'
  import { bandOf } from '../../../../../extensions/tiptap/CustomPaginationExtension/HeadersFootersExtension'
  import { _$_edgeDialog } from '../../../../../stores/headersFooters.store'
  import OptionsDialog from '../../../modal/OptionsDialog.svelte'
  import { edgeContext, setEdges } from './headerFooterActions'

  const PX_PER_INCH = 96
  const context = edgeContext()
  const settings: HeadersFooters = context?.settings ?? { parts: {} }
  const inches = (edge: 'header' | 'footer'): number =>
    Number(
      (
        (context
          ? edgeDistance(
              settings,
              edge,
              bandOf(
                context.editor.storage.PaginationPlus as unknown as Parameters<typeof bandOf>[0],
                edge
              )
            )
          : DEFAULT_DISTANCE) / PX_PER_INCH
      ).toFixed(2)
    )

  let _isFirstDifferent = $state(!!settings.isFirstDifferent)
  let _isEvenDifferent = $state(!!settings.isEvenDifferent)
  let _top = $state(inches('header'))
  let _bottom = $state(inches('footer'))
  const before = { top: inches('header'), bottom: inches('footer') }

  const close = (): void => _$_edgeDialog.set(false)
  function apply(): void {
    if (context) {
      setEdges(context, {
        ...settings,
        isFirstDifferent: _isFirstDifferent || undefined,
        isEvenDifferent: _isEvenDifferent || undefined,
        // Left as it is, the distance goes on following the margin.
        headerTop: _top === before.top ? settings.headerTop : Math.max(0, _top) * PX_PER_INCH,
        footerBottom:
          _bottom === before.bottom ? settings.footerBottom : Math.max(0, _bottom) * PX_PER_INCH
      })
    }
    close()
  }
</script>

<OptionsDialog
  title={$_('Header and Footer Options')}
  size="narrow"
  onClose={close}
  onEnter={apply}
>
  <div class="ld-body ld-form">
    <b>{$_('Page differences')}</b>
    <label class="ld-choice">
      <input type="checkbox" bind:checked={_isFirstDifferent} />
      {$_('Different First Page')}
    </label>
    <label class="ld-choice">
      <input type="checkbox" bind:checked={_isEvenDifferent} />
      {$_('Different Odd & Even Pages')}
    </label>
    <b>{$_('Distance from the edge')}</b>
    <label class="ld-field">
      <span>{$_('Header from Top')}</span>
      <input type="number" min="0" max="5" step="0.1" bind:value={_top} /> in
    </label>
    <label class="ld-field">
      <span>{$_('Footer from Bottom')}</span>
      <input type="number" min="0" max="5" step="0.1" bind:value={_bottom} /> in
    </label>
  </div>
  <footer>
    <span></span>
    <button type="button" class="ld-button is-main" onclick={apply}>{$_('OK')}</button>
    <button type="button" class="ld-button" onclick={close}>{$_('Cancel')}</button>
  </footer>
</OptionsDialog>

<style>
  .ld-field span {
    flex: 1;
  }
</style>
