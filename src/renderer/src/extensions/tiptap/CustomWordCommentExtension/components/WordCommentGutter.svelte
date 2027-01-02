<script lang="ts">
  /** The comments in the margin, each next to its text. */
  import { onMount, tick } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import { reviewerColor } from '../../CustomReviewExtension/changeMarks'
  import { commentsOf, type CommentItem } from '../comments'
  import { commentKey } from '../CustomWordCommentExtension'
  import { _$_wordCommentFocus } from '../stores/commentFocus.store'
  import CommentThread from './CommentThread.svelte'

  let { editor }: { editor: Editor } = $props()

  const GAP = 8

  let _comments = $state.raw<CommentItem[]>([])
  let _tops = $state.raw<Record<string, number>>({})
  let _active = $state<string | null>(null)
  let _element: HTMLElement
  let _frame = 0

  /** Each card is next to its text, and under the one before. The open one has its place. */
  function place(): void {
    const { view } = editor
    if (editor.isDestroyed || !_element?.isConnected || !_comments.length) return
    const box = _element.getBoundingClientRect()
    // The page can be shown larger or smaller than it is.
    const zoom = box.width / _element.offsetWidth || 1
    const cards = _comments.map(({ id, from }) => {
      let top = 0
      try {
        top = (view.coordsAtPos(from).top - box.top) / zoom
      } catch {
        // The text is not on the page yet.
      }
      const card = _element.querySelector<HTMLElement>(`[data-card="${CSS.escape(id)}"]`)
      return { id, top, height: card?.offsetHeight ?? 60 }
    })
    const at = Math.max(
      0,
      cards.findIndex(({ id }) => id === _active)
    )
    const tops: Record<string, number> = { [cards[at].id]: cards[at].top }
    for (let i = at + 1; i < cards.length; i += 1) {
      const before = cards[i - 1]
      tops[cards[i].id] = Math.max(cards[i].top, tops[before.id] + before.height + GAP)
    }
    for (let i = at - 1; i >= 0; i -= 1) {
      tops[cards[i].id] = Math.min(cards[i].top, tops[cards[i + 1].id] - cards[i].height - GAP)
    }
    if (Object.keys(tops).some((id) => tops[id] !== _tops[id])) _tops = tops
  }

  const placeSoon = (): void => {
    cancelAnimationFrame(_frame)
    _frame = requestAnimationFrame(place)
  }

  function refresh(): void {
    const isHidden = editor.storage.review?.hideResolvedComments
    const all = commentsOf(editor.state.doc)
    const next = isHidden ? all.filter(({ resolved }) => !resolved) : all
    if (next.length !== _comments.length || next.some((one, i) => one !== _comments[i])) {
      _comments = next
    }
    _active = commentKey.getState(editor.state)?.active ?? null
    void tick().then(placeSoon)
  }

  onMount(() => {
    editor.on('transaction', refresh)
    // Pages, pictures and fonts move the text without an edit.
    const sizes = new ResizeObserver(placeSoon)
    sizes.observe(editor.view.dom)
    sizes.observe(_element)
    refresh()
    return () => {
      cancelAnimationFrame(_frame)
      sizes.disconnect()
      editor.off('transaction', refresh)
    }
  })

  function open(id: string): void {
    if (_active === id) return
    editor.commands.setActiveComment(id)
    _$_wordCommentFocus.set({ id, scroll: false, source: 'gutter' })
  }
</script>

<div class="comment-margin" bind:this={_element}>
  {#each _comments as comment (comment.id)}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -- a card that opens, with buttons in it -->
    <div
      class="comment-card"
      class:is-active={_active === comment.id}
      data-card={comment.id}
      role="group"
      aria-label={comment.author}
      tabindex="0"
      style="top: {_tops[comment.id] ?? 0}px; --review-color: {reviewerColor(comment.author)}"
      onclick={() => open(comment.id)}
      onkeydown={(event) => event.key === 'Enter' && open(comment.id)}
    >
      <CommentThread {editor} {comment} isOpen={_active === comment.id} />
    </div>
  {/each}
</div>

<style>
  .comment-margin {
    position: absolute;
    top: 0;
    right: -272px;
    width: 256px;
    height: 0;
    font-family: var(--brand-font-sans);
    font-size: 12.5px;
    line-height: 1.4;
  }
  .comment-card {
    position: absolute;
    width: 100%;
    padding: 9px 10px;
    border: 1px solid var(--line);
    border-inline-start: 3px solid var(--review-color);
    border-radius: 8px;
    background: var(--panel);
    color: var(--text);
    cursor: pointer;
    transition: top 0.15s ease-out;
  }
  .comment-card:hover {
    border-color: var(--fieldline);
    border-inline-start-color: var(--review-color);
  }
  .comment-card:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .comment-card.is-active {
    z-index: 2;
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.16);
    cursor: default;
  }
  @media (prefers-reduced-motion: reduce) {
    .comment-card {
      transition: none;
    }
  }
</style>
