<!-- How to find things, the keys, and where to report a problem. -->
<script lang="ts">
  import { _ } from 'svelte-i18n'
  import { PROBLEMS_PAGE } from '../../../../services/file/fileActions'
  import { isMacPlatform } from '../../../../services/save/saveShortcut'
  import EditorCommonUtils from '../../../../utils/common.utils'
  import FileCard from '../FileCard.svelte'

  let {
    hasDocument,
    isDesktop,
    run
  }: { hasDocument: boolean; isDesktop: boolean; run: (action: () => unknown) => void } = $props()

  const isMac = isMacPlatform(navigator)
  const main = isMac ? '⌘' : 'Ctrl'
  const shift = isMac ? '⇧' : 'Shift'
  const keys = $derived(
    [
      ['Save', [main, 'S']],
      ['Save As', [main, shift, 'S']],
      ['Open', [main, 'O']],
      ['Print', [main, 'P']],
      isDesktop && ['New document', [main, 'N']],
      isDesktop && ['Close document', [main, 'W']],
      ['Find', [main, 'F']],
      ['Undo', [main, 'Z']],
      isDesktop && ['Terminal', ['Ctrl', '`']]
    ].filter((item): item is [string, string[]] => !!item)
  )

  async function tour(): Promise<void> {
    const { startEditorTour, startHomeTour } = await import('../../../../lib/tourManager')
    if (hasDocument) startEditorTour()
    else startHomeTour()
  }
</script>

<div class="cards">
  <FileCard
    icon="magnifying-glass"
    title={$_('Find a command')}
    text={$_('Type what you want to do and run it.')}
    onclick={() => run(() => (window as any)._$_commandPalette?.open?.(''))}
  />
  <FileCard
    icon="compass"
    title={$_('Take the tour')}
    text={$_('See the main tools in a minute.')}
    onclick={() => run(tour)}
  />
  <FileCard
    icon="bug"
    title={$_('Report a problem')}
    text={$_('Opens the public page where problems are followed.')}
    onclick={() => run(() => EditorCommonUtils.openRepo(PROBLEMS_PAGE))}
  />
</div>

<div class="keys">
  <h3>{$_('Keyboard shortcuts')}</h3>
  <dl>
    {#each keys as [label, combination] (label)}
      <div>
        <dt>{$_(label)}</dt>
        <dd>
          {#each combination as key (key)}<kbd>{key}</kbd>{/each}
        </dd>
      </div>
    {/each}
  </dl>
</div>

<style>
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    gap: 10px;
    margin-bottom: 22px;
  }
  h3 {
    margin: 0 0 6px;
    color: var(--muted);
    font-size: 11.5px;
    font-weight: 600;
  }
  dl {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    column-gap: 30px;
    margin: 0;
  }
  dl div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 34px;
    border-bottom: 1px solid var(--line);
    color: var(--text);
    font-size: 13px;
  }
  dd {
    display: flex;
    gap: 3px;
    margin: 0;
  }
  kbd {
    min-width: 22px;
    padding: 1px 6px;
    border: 1px solid var(--line);
    border-radius: 5px;
    background: var(--hover);
    font: inherit;
    font-size: 11.5px;
    text-align: center;
  }
  :global(html[data-touch]) .keys {
    display: none;
  }
</style>
