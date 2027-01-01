<script module lang="ts">
  /** The open menus, the last one opened at the end. */
  const open: (() => void)[] = []

  // The text keeps the focus while a menu is open, so the key arrives there.
  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || open.length === 0) return
    // A field in a menu has its own use for the key as well.
    if (!(event.target as Element).closest?.('input, textarea')) {
      event.preventDefault()
      event.stopPropagation()
    }
    open[open.length - 1]()
  }
  window.addEventListener('keydown', onKeydown, true)

  const forget = (close: () => void): void => {
    const at = open.lastIndexOf(close)
    if (at >= 0) open.splice(at, 1)
  }
</script>

<script lang="ts">
  import { _ } from 'svelte-i18n'
  import { onMount, onDestroy, mount, unmount, flushSync } from 'svelte'
  import tippy, { type Instance as TippyInstance, type Placement as TippyPlacement } from 'tippy.js'
  import 'tippy.js/dist/tippy.css'

  let {
    __component = null,
    __props = {},
    __trigger = 'click',
    __placement = 'bottom-start',
    __offset = [0, 4],
    __interactive = true,
    __delay = [0, 0],
    __disabled = false,
    isOpen = $bindable(false)
  } = $props<{
    __component?: any
    __props?: any
    __trigger?: string
    __placement?: TippyPlacement
    __offset?: [number, number]
    __interactive?: boolean
    __delay?: [number, number]
    __disabled?: boolean
    isOpen?: boolean
  }>()

  let container = $state<HTMLElement | null>(null)
  let tooltipDiv = $state<HTMLElement | null>(null)
  let tippyInstance: TippyInstance | null = null
  let tooltipComponent: any = null

  // Built when it is opened. Each ribbon has dozens of menus, and building them
  // all made a document slower to open and used memory for menus nobody opens.
  let isBuilt = $state(false)

  const build = (): void => {
    isBuilt = true
    flushSync()
    if (!__component || !tooltipDiv) return
    destroy()
    tooltipComponent = mount(__component, {
      target: tooltipDiv,
      props: { ...__props, __closeContextMenu: close }
    })
    flushSync()
  }

  const destroy = (): void => {
    if (tooltipComponent) void unmount(tooltipComponent)
    tooltipComponent = null
  }

  onMount(() => {
    if (!container || !tooltipDiv) return

    tippyInstance = tippy(container, {
      content: tooltipDiv,
      allowHTML: true,
      interactive: __interactive,
      trigger: __trigger,
      placement: __placement,
      offset: __offset,
      delay: __delay,
      arrow: false,
      duration: [90, 60],
      appendTo: () => document.body,
      animation: 'fade',
      maxWidth: 'none',
      popperOptions: {
        modifiers: [
          { name: 'preventOverflow', options: { boundary: 'viewport', padding: 8 } },
          {
            name: 'flip',
            options: {
              fallbackPlacements: __placement.startsWith('bottom')
                ? ['top-start', 'bottom-end', 'top-end']
                : []
            }
          }
        ]
      },
      onShow() {
        build()
        isOpen = true
        forget(close)
        open.push(close)
        document.body.classList.add('command-center-active')
      },
      onHide() {
        isOpen = false
        forget(close)
      },
      onHidden() {
        destroy()
        document.body.classList.remove('command-center-active')
      }
    })
  })

  onDestroy(() => {
    forget(close)
    destroy()
    tippyInstance?.destroy()
  })

  $effect(() => {
    if (!tippyInstance) return
    tippyInstance.setProps({
      trigger: __trigger,
      placement: __placement,
      offset: __offset,
      interactive: __interactive,
      delay: __delay
    })
    if (__disabled) {
      tippyInstance.hide()
      tippyInstance.disable()
    } else {
      tippyInstance.enable()
    }
  })

  /** Close this menu from a bound component reference or its content slot. */
  export function close(): void {
    tippyInstance?.hide()
  }

  /** @deprecated Prefer `close()` for new callers. */
  export function hide(): void {
    close()
  }

  export function show(): void {
    tippyInstance?.show()
  }
</script>

<span bind:this={container} class="">
  <slot />
</span>
<div class="hidden">
  <div bind:this={tooltipDiv} class="">
    {#if !__component && isBuilt}
      <!--
        Consumers opt into closing on an item-by-item basis:
        <svelte:fragment slot="content" let:closeContextMenu>
          <button onclick={() => { action(); closeContextMenu() }}>…</button>
        </svelte:fragment>

        Component content receives the same callback as the
        `__closeContextMenu` prop.
      -->
      <slot name="content" closeContextMenu={close} />
    {/if}
  </div>
</div>

<style lang="postcss">
  :global(.tippy-box) {
    background-color: transparent !important;
    box-shadow: none !important;
  }

  :global(.tippy-content) {
    padding: 0 !important;
  }

  :global(.tippy-arrow) {
    color: var(--panel) !important;
  }

  /* Dim background for total focus */
  :global(body.command-center-active) {
    --bg-dim: rgba(0, 0, 0, 0.3);
  }
</style>
