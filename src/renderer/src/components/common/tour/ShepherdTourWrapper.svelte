<script lang="ts">
  import 'shepherd.js/dist/css/shepherd.css'
  import { onMount } from 'svelte'
  // ShepherdTourWrapper.svelte
  let {
    __title = '',
    StepComponent,
    previousStep = undefined,
    previousHeight = undefined,
    currentStep = 1,
    totalSteps = 1
  } = $props<{
    __title?: string
    StepComponent: any
    previousStep?: number
    previousHeight?: number
    currentStep?: number
    totalSteps?: number
  }>()

  // Render the previous step first, then move to the current one on the
  // next frame so the width/colour transition actually plays. Reading the
  // props once is intended: each tour step mounts its own wrapper.
  // svelte-ignore state_referenced_locally
  let shownStep = $state(previousStep ?? currentStep)

  let root: HTMLDivElement | undefined = $state()

  // Start at the previous step's height, then ease to this step's own
  // height and hand back to auto, so the popover does not jump on Next/Back.
  function animateHeightFrom(from: number | undefined): void {
    // === undefined rather than !from: a measured 0 must not fail silently.
    if (!root || from === undefined) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    // offsetHeight, not scrollHeight: the body's slide-in starts at
    // translateY(8px), which scrollHeight counts as 8 px of overflow.
    const to = root.offsetHeight
    if (Math.abs(to - from) < 2) return

    const el = root
    el.style.height = `${from}px`
    el.style.overflow = 'hidden'
    void el.offsetHeight // commit the start height before transitioning
    el.style.transition = 'height 320ms cubic-bezier(0.22, 1, 0.36, 1)'
    el.style.height = `${to}px`

    const release = (event: TransitionEvent): void => {
      if (event.target !== el || event.propertyName !== 'height') return
      el.removeEventListener('transitionend', release)
      el.style.height = ''
      el.style.overflow = ''
      el.style.transition = ''
    }
    el.addEventListener('transitionend', release)
  }

  onMount(() => {
    animateHeightFrom(previousHeight)
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => (shownStep = currentStep))
    })
    return () => cancelAnimationFrame(frame)
  })
</script>

<div class="overflow-auto" bind:this={root}>
  <!-- <div class="min-w-[300px] max-w-[400px] overflow-hidden"> -->
  <!-- Adobe-style Header: High Density Info -->
  <div class="flex items-center justify-between mb-4 border-b border-[--theme-border-subtle] pb-2">
    {#if __title}
      <div class="flex items-center gap-2">
        <!-- <i class="ph-bold ph-terminal-window text-primary"></i> -->
        <span class="font-900 tracking-widest text-primary">
          {__title}
        </span>
      </div>
    {/if}

    <!-- Innovative Step Counter -->
    <div class="flex items-center gap-1">
      {#each Array(totalSteps) as _, i}
        <div
          class="h-1 rd-full transition-all duration-500 ease-out motion-reduce:transition-none {i <
          shownStep
            ? 'w-4 bg-primary'
            : 'w-1 bg-base-content/10'}"
        ></div>
      {/each}
    </div>
  </div>

  <!-- Content Injection -->
  <div class="step-body-transition">
    <svelte:component this={StepComponent} />
  </div>
</div>

<style lang="postcss">
  .step-body-transition {
    animation: slideUp 0.4s cubic-bezier(0.16, 1, 0.3, 1);
  }
  @keyframes slideUp {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  :global(.shepherd-modal-overlay-container) {
    /* width: 100vw !important; */
    /* Dimmed but not blurred: blurring the whole window took about 100 MB of
       graphics memory for as long as a tour was open. */
    @apply !w-[100vw] !h-[100vh] !bg-transparent !bg-opacity-30;
  }
  /* The main popover container */
  :global(.shepherd-element) {
    /* background: var(--theme-popover-bg) !important; */

    background: var(--theme-popover-bg) !important;

    /* The Blur Effect */

    /* Border and Shadow to make the blur "pop" */
    /* border: 1px solid var(--theme-border-subtle) !important; */
    /* box-shadow: 0 8px 32px 0 rgba(0, 0, 0, 0.3); */

    color: var(--color-base-content) !important;
    border: 1px solid var(--theme-border-subtle);
    border-radius: 12px; /* Rounded modern look */
    box-shadow:
      0 10px 15px -3px rgba(0, 0, 0, 0.1),
      0 4px 6px -2px rgba(0, 0, 0, 0.05);
    max-width: calc(100vw - 24px);
    width: 50%;
    padding: 0.5rem;
  }
  /* The buttons under the text stay in reach on a low screen. */
  :global(.shepherd-element .shepherd-text) {
    max-height: calc(var(--app-height, 100vh) - 170px);
    overflow-y: auto;
  }
  @media (max-width: 1023px) {
    :global(.shepherd-element) {
      width: min(560px, calc(100vw - 24px));
    }
  }

  /* The arrow pointing to the element */
  :global(.shepherd-arrow:before) {
    /* background: var(--theme-popover-bg) !important;
    border: 1px solid var(--theme-border-subtle); */

    background: var(--theme-popover-bg) !important;
  }

  /* Header/Title styling */
  :global(.shepherd-header) {
    background: transparent !important;
    /* padding: 0.75rem 0.75rem 0; */
    padding: 0 0.75rem;
  }

  :global(.shepherd-title) {
    color: var(--theme-text-1) !important;
    font-weight: 700;
    font-size: 1.1rem;
  }

  /* Content body */
  :global(.shepherd-text) {
    color: var(--theme-text-1) !important;
    line-height: 1.6;
    padding: 0.75rem !important;
    font-size: 0.95rem;
  }

  /* Primary button (Next, Done, Yes): the accent fill with --accent-on ink,
     the pair main.css measures for both themes (as .dash-primary). */
  :global(.shepherd-button) {
    background: var(--accent) !important;
    color: var(--accent-on) !important;
    border-radius: 60px !important;
    padding: 0.5rem 1rem !important;
    font-weight: 600 !important;
    transition: all 0.2s ease;
    border: none !important;
    cursor: pointer;
  }

  /* Darken on hover, as .dash-primary does: lightening the fill was what
     made the label disappear. */
  :global(.shepherd-button:hover) {
    background: color-mix(in srgb, var(--accent) 88%, #000000) !important;
    box-shadow: 0 4px 12px rgba(0, 190, 172, 0.3);
  }

  /* Secondary buttons (Back, No): outline style. */
  :global(.shepherd-button-secondary) {
    background: transparent !important;
    color: var(--theme-text-1) !important;
    border: 1px solid var(--theme-border-subtle) !important;
  }

  :global(.shepherd-button-secondary:hover) {
    background: var(--color-base-200) !important;
    color: var(--theme-text-1) !important;
    box-shadow: none;
  }

  /* Skip tour: a plain text link pushed to the far left of the footer, away
     from Back / Next, so it is not hit by mistake. */
  :global(.shepherd-footer .shepherd-button-skip) {
    margin-right: auto !important;
    background: transparent !important;
    color: var(--theme-text-1) !important;
    font-weight: 500 !important;
    padding-left: 0.25rem !important;
    padding-right: 0.25rem !important;
  }

  :global(.shepherd-footer .shepherd-button-skip:hover) {
    background: transparent !important;
    text-decoration: underline;
    box-shadow: none;
  }

  /* The Backdrop (Dimming effect) */
  :global(.shepherd-modal-overlay-container) {
    opacity: 0.8;
    fill: var(--theme-backdrop-strong) !important;
  }
</style>
