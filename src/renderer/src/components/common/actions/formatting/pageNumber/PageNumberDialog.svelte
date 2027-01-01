<script lang="ts">
  /** "Page Number": format, position, chapter, count, and the pages it is for. */
  import { _ } from 'svelte-i18n'
  import {
    CHAPTER_SEPARATORS,
    MAX_START,
    pageNumberText,
    type PageEdge,
    type PageNumberLook
  } from '../../../../../extensions/tiptap/CustomPaginationExtension/pageNumbers'
  import { _$_pageNumberDialog } from '../../../../../stores/pageNumbers.store'
  import OptionsDialog from '../../../modal/OptionsDialog.svelte'
  import FontRow from '../FontRow.svelte'
  import {
    changePageNumbers,
    countOf,
    fontOf,
    lookOf,
    newLook,
    pageNumberContext,
    POSITIONS,
    withFont,
    type Reach
  } from './pageNumberActions'
  import PageNumberFormat from './PageNumberFormat.svelte'

  let { page, edge: openedEdge }: { page: number; edge: PageEdge | null } = $props()

  const NAMES: Record<string, string> = {
    'header-left': 'Top Left',
    'header-center': 'Top Center',
    'header-right': 'Top Right',
    'header-inside': 'Top Inside',
    'header-outside': 'Top Outside',
    'footer-left': 'Bottom Left',
    'footer-center': 'Bottom Center',
    'footer-right': 'Bottom Right',
    'footer-inside': 'Bottom Inside',
    'footer-outside': 'Bottom Outside'
  }
  const SEPARATOR_NAMES = ['hyphen', 'period', 'colon', 'en dash', 'em dash']
  const REACHES: [Reach, string][] = [
    ['document', 'Entire document'],
    ['from', 'From current page'],
    ['section', 'Current section']
  ]

  // The dialog starts from what it was opened for, and then has its own state.
  const context = pageNumberContext()
  // svelte-ignore state_referenced_locally
  if (context) context.page = Math.min(page, context.pages.length)
  // svelte-ignore state_referenced_locally
  const old = context && openedEdge ? lookOf(context, openedEdge) : null
  const count = context ? countOf(context) : { value: 1 }

  let _look = $state<PageNumberLook>(old ?? newLook('center'))
  // svelte-ignore state_referenced_locally
  let _edge = $state<PageEdge>(openedEdge ?? 'footer')
  let _reach = $state<Reach>('document')
  let _startsAt = $state(count.start !== undefined)
  let _start = $state(count.start ?? 1)
  let _hasCount = $state(false)

  const _example = $derived(
    pageNumberText(_look, _startsAt ? _start : 1, context?.pages.length ?? 1, 1)
  )

  const close = (): void => _$_pageNumberDialog.set(null)

  function apply(): void {
    if (context) {
      changePageNumbers(context, {
        edge: _edge,
        look: $state.snapshot(_look),
        reach: _reach,
        movedFrom: old && openedEdge ? openedEdge : undefined,
        // Not touched: the other places where the count starts again stay.
        start: !_hasCount
          ? undefined
          : _startsAt
            ? Math.min(MAX_START, Math.max(0, Math.round(_start) || 0))
            : null
      })
    }
    close()
  }

  const setChapter = (patch: Partial<NonNullable<PageNumberLook['chapter']>>): void => {
    _look.chapter = { level: 1, separator: '-', ..._look.chapter, ...patch }
  }
</script>

<OptionsDialog title={$_('Page Number')} size="form" onClose={close} onEnter={apply}>
  <div class="ld-body ld-form">
    <label class="ld-field">
      <span>{$_('Format')}</span>
      <PageNumberFormat bind:look={_look} />
    </label>
    <label class="ld-field">
      <span>{$_('Position')}</span>
      <select
        value="{_edge}-{_look.align}"
        onchange={(event) => {
          const place = POSITIONS.find(
            ({ edge, align }) => `${edge}-${align}` === event.currentTarget.value
          )!
          _edge = place.edge
          _look.align = place.align
        }}
      >
        {#each POSITIONS as { edge, align } (`${edge}-${align}`)}
          <option value="{edge}-{align}">{$_(NAMES[`${edge}-${align}`])}</option>
        {/each}
      </select>
    </label>
    <div class="ld-field">
      <span>{$_('Font')}</span>
      <FontRow
        font={fontOf(_look)}
        onChange={(patch) => (_look = withFont($state.snapshot(_look), patch))}
      />
    </div>

    <label class="ld-choice">
      <input
        type="checkbox"
        checked={!!_look.chapter}
        onchange={(event) =>
          event.currentTarget.checked ? setChapter({}) : (_look.chapter = undefined)}
      />
      {$_('Include chapter number')}
    </label>
    <div class="chapter">
      <label class="ld-field">
        <span>{$_('Chapter starts with style')}</span>
        <select
          disabled={!_look.chapter}
          value={String(_look.chapter?.level ?? 1)}
          onchange={(event) => setChapter({ level: Number(event.currentTarget.value) })}
        >
          {#each [1, 2, 3, 4, 5, 6] as level (level)}
            <option value={String(level)}>{$_('Heading')} {level}</option>
          {/each}
        </select>
      </label>
      <label class="ld-field">
        <span>{$_('Use separator')}</span>
        <select
          disabled={!_look.chapter}
          value={_look.chapter?.separator ?? '-'}
          onchange={(event) => setChapter({ separator: event.currentTarget.value })}
        >
          {#each CHAPTER_SEPARATORS as sign, i (sign)}
            <option value={sign}>{sign} ({$_(SEPARATOR_NAMES[i])})</option>
          {/each}
        </select>
      </label>
    </div>

    <b>{$_('Page numbering')}</b>
    <label class="ld-choice">
      <input
        type="radio"
        name="count"
        value={false}
        bind:group={_startsAt}
        onchange={() => (_hasCount = true)}
      />
      {$_('Continue from previous section')}
    </label>
    <div class="ld-field">
      <label class="ld-choice">
        <input
          type="radio"
          name="count"
          value={true}
          bind:group={_startsAt}
          onchange={() => (_hasCount = true)}
        />
        {$_('Start at')}
      </label>
      <input
        type="number"
        min="0"
        max={MAX_START}
        aria-label={$_('Start at')}
        bind:value={_start}
        oninput={() => {
          _startsAt = true
          _hasCount = true
        }}
      />
      <output>{_example}</output>
    </div>

    <b>{$_('Apply to')}</b>
    <div class="reach">
      {#each REACHES as [reach, name] (reach)}
        <label class="ld-choice">
          <input type="radio" name="reach" value={reach} bind:group={_reach} />
          {$_(name)}
        </label>
      {/each}
    </div>
  </div>
  <footer>
    <span></span>
    <button type="button" class="ld-button is-main" onclick={apply}>{$_('OK')}</button>
    <button type="button" class="ld-button" onclick={close}>{$_('Cancel')}</button>
  </footer>
</OptionsDialog>

<style>
  .ld-field > span {
    flex: none;
    width: 74px;
  }
  .ld-field > select {
    flex: 1;
  }
  .chapter {
    display: grid;
    gap: 8px;
    padding-inline-start: 20px;
  }
  .chapter .ld-field > span {
    width: 150px;
  }
  b {
    margin-top: 4px;
  }
  output {
    margin-inline-start: auto;
    opacity: 0.7;
  }
  .reach {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 18px;
  }
</style>
