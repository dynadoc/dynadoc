<script lang="ts">
  import { onMount } from 'svelte'
  import { _ } from 'svelte-i18n'
  import { _$_documentEditorsList } from '../../../stores/editor.store'
  import type { NavigationTab } from '../../../models/Tab'
  import Platform from '../../../libs/platform'
  import { duplicateChild, itemOfTab } from '../../../services/document/documentFileMenu'
  import { fileIcon } from '../../../services/document/fileIcon'
  import { tabSuffix } from '../../../services/document/documentFiles'
  import NavigationTabContextMenu from '../../common/contextMenu/components/NavigationTabContextMenu.svelte'
  import ContextMenu from '../../common/contextMenu/ContextMenu.svelte'
  import NavigationTabPopupMenu from '../../common/contextMenu/components/NavigationTabPopupMenu.svelte'
  import EditorCommonUtils from '../../../utils/common.utils'
  import { nodeApi } from '../../../utils/shims/node'

  type LiteTab = {
    id: string
    title?: string
    displayTitle?: string
    suffix?: string
    isActive?: boolean
    isDirty?: boolean
    isSaving?: boolean
  }

  // Svelte 5 Props
  let {
    __elements = [],
    __onSelect = null,
    __onClose = null
  } = $props<{
    __elements?: Array<NavigationTab | LiteTab>
    __onSelect?: ((id: string) => void) | null
    __onClose?: ((id: string) => void) | null
  }>()

  let scrollContainer = $state<HTMLElement>()
  let _contextMenuOpen = $state(false)
  let _contextMenuX = $state(0)
  let _contextMenuY = $state(0)
  let _contextMenuTab = $state<NavigationTab | null>(null)
  let draggingTabId = $state<string | null>(null)
  let dragOverTabId = $state<string | null>(null)
  let dragInsertPosition = $state<'before' | 'after'>('before')
  let nowTick = $state(Date.now())

  function buildUniqueTabKeys<T extends { id?: string; documentPath?: string; title?: string }>(
    tabs: T[]
  ): Array<T & { __key: string }> {
    const seen = new Map<string, number>()
    const normalized = tabs.filter(Boolean) as T[]
    return normalized.map((tab, index) => {
      const base =
        (tab?.id ?? tab?.documentPath ?? tab?.title ?? `tab-${index}`)?.toString() || `tab-${index}`
      const count = seen.get(base) ?? 0
      seen.set(base, count + 1)
      const key = count === 0 ? base : `${base}::${count}`
      return { ...tab, __key: key }
    })
  }

  const displayTabs = $derived(
    buildUniqueTabKeys(
      ((__elements || []) as NavigationTab[]).filter(Boolean).map((tab, _index, tabs) => ({
        ...tab,
        displayTitle: (tab as LiteTab).displayTitle || tab.title || $_('Untitled'),
        suffix: (tab as LiteTab).suffix || tabSuffix(tab, tabs)
      }))
    )
  )

  const handleSelectTab = (tabId: string): void => __onSelect?.(tabId)

  function handleDragStartTab(tabId: string) {
    draggingTabId = tabId
  }

  function handleDragOverTab(event: DragEvent, tabId: string) {
    event.preventDefault()
    dragOverTabId = tabId
    const target = event.currentTarget as HTMLElement
    if (target) {
      const rect = target.getBoundingClientRect()
      dragInsertPosition = event.clientX < rect.left + rect.width / 2 ? 'before' : 'after'
    }
  }

  function handleDropTab(targetId: string) {
    if (!draggingTabId || draggingTabId === targetId) return
    const ids = displayTabs.map((tab) => tab.id)
    const fromIndex = ids.indexOf(draggingTabId)
    const toIndex = ids.indexOf(targetId)
    if (fromIndex < 0 || toIndex < 0) return
    ids.splice(fromIndex, 1)
    const insertIndex = dragInsertPosition === 'after' ? toIndex + 1 : toIndex
    ids.splice(insertIndex > ids.length ? ids.length : insertIndex, 0, draggingTabId)
    _$_documentEditorsList.reorderByIds(ids)
    draggingTabId = null
    dragOverTabId = null
    dragInsertPosition = 'before'
  }

  function handleContextMenu(event: MouseEvent, tab: NavigationTab) {
    event.preventDefault()
    event.stopPropagation()
    _contextMenuX = event.clientX
    _contextMenuY = event.clientY
    _contextMenuTab = tab
    _contextMenuOpen = true
  }

  async function handleCloseTab(e: MouseEvent, tab: NavigationTab) {
    e.stopPropagation() // Prevent tab selection when closing
    if (__onClose) return __onClose(tab.id)

    const editor = _$_documentEditorsList.getItem(tab.id)
    // Check the unsaved status only on desktop because on web and mobile the save is automatic
    if (Platform.isDesktopPlatform) {
      const ok = await EditorCommonUtils.confirmCloseIfUnsaved(editor)
      if (!ok) return
    }

    _$_documentEditorsList.closeTab(tab.id)
  }

  async function revealTab(tab: NavigationTab) {
    if (!tab?.documentPath) return
    // For a file of a document: where the user keeps that document.
    const file = _$_documentEditorsList.getItem(tab.id)?.document?.getUserFile() || tab.documentPath
    const target = nodeApi.path?.dirname?.(file) || file
    await window.api.openFile(target)
  }

  /** A file of a document is copied in it; a document is opened once more. */
  async function duplicateTab(tab: NavigationTab) {
    const editor = _$_documentEditorsList.getItem(tab.id)
    if (tab.isChild && editor) await duplicateChild(itemOfTab(editor))
    else if (tab.documentPath) {
      await EditorCommonUtils.addNewDocumentEditor(tab.documentPath, null)
    }
  }

  function pinTab(tab: NavigationTab) {
    const others = displayTabs.map((one) => one.id).filter((id) => id !== tab.id)
    _$_documentEditorsList.reorderByIds([tab.id, ...others])
  }

  function formatRemaining(ms: number): string {
    if (!Number.isFinite(ms)) return ''
    if (ms <= 0) return $_('Expired')
    const minute = 60_000
    const hour = 60 * minute
    const day = 24 * hour
    if (ms < minute) return '<1m'
    if (ms < hour) return `${Math.max(1, Math.round(ms / minute))}m`
    if (ms < day) {
      const hours = Math.floor(ms / hour)
      const mins = Math.floor((ms % hour) / minute)
      return mins ? `${hours}h ${mins}m` : `${hours}h`
    }
    const days = Math.floor(ms / day)
    const hours = Math.floor((ms % day) / hour)
    return hours ? `${days}d ${hours}h` : `${days}d`
  }

  function getEphemeralBadge(tab: NavigationTab): {
    label: string
    isExpired: boolean
    deadlineLabel: string
    tone: 'danger' | 'warning' | 'safe'
    readsLeft?: number | null
    writesLeft?: number | null
  } | null {
    nowTick
    const editor = _$_documentEditorsList.getItem(tab.id)
    const remaining = editor?.document?.getEphemeralTimeRemaining?.()
    if (!remaining) return null
    const label = formatRemaining(remaining.remainingMs)
    if (!label) return null
    const deadlineLabel = new Date(remaining.deadlineAt).toLocaleString()
    const tone =
      remaining.remainingMs <= 3_600_000
        ? 'danger'
        : remaining.remainingMs <= 86_400_000
          ? 'warning'
          : 'safe'
    return {
      label,
      isExpired: remaining.remainingMs <= 0,
      deadlineLabel,
      tone,
      readsLeft: typeof remaining.readsLeft === 'number' ? remaining.readsLeft : null,
      writesLeft: typeof remaining.writesLeft === 'number' ? remaining.writesLeft : null
    }
  }

  function getTabMaxWidth(tab: NavigationTab) {
    const badge = getEphemeralBadge(tab)
    if (tab.isDirty || badge) {
      return '320px'
    }
    return '220px'
  }

  onMount(() => {
    const id = window.setInterval(() => {
      nowTick = Date.now()
    }, 60_000)
    return () => window.clearInterval(id)
  })
  $effect(() => {
    const activeTab = __elements.find((t) => t.isActive)
    if (activeTab && scrollContainer) {
      // Small delay to ensure DOM is updated
      setTimeout(() => {
        // The list may be gone by now: a narrow window replaces it.
        const activeEl = scrollContainer?.querySelector('.tab-active')
        if (activeEl) {
          activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
        }
      }, 50)
    }
  })
</script>

<div class="tablist-root flex flex-col w-full bg-base-200">
  <div class="tablist-header flex items-center h-10 px-1 relative">
    <div
      bind:this={scrollContainer}
      class="tablist-scroll flex-grow flex items-center overflow-x-auto no-scrollbar h-full scroll-smooth"
    >
      {#each displayTabs as element (element.__key)}
        {@const badge = fileIcon(element.documentExtension, element.documentContentType)}
        <ContextMenu
          __component={NavigationTabPopupMenu}
          __trigger={draggingTabId ? 'manual' : 'mouseenter'}
          __placement="bottom-start"
          __offset={[0, 8]}
          __interactive={!draggingTabId}
          __delay={[180, 80]}
          __disabled={Boolean(draggingTabId)}
          __props={{
            __tab: element,
            __onReveal: () => revealTab(element),
            __onClose: (e) => handleCloseTab(e, element),
            __onPin: () => pinTab(element),
            __onDuplicate: () => duplicateTab(element)
          }}
        >
          <button
            onclick={() => handleSelectTab(element.id)}
            oncontextmenu={(event) => handleContextMenu(event, element)}
            draggable={true}
            ondragstart={() => handleDragStartTab(element.id)}
            ondragover={(event) => handleDragOverTab(event, element.id)}
            ondrop={() => handleDropTab(element.id)}
            class="relative h-full flex items-center px-4 gap-3 min-w-[120px]
                   transition-all duration-200 group border-r border-base-100/30 rounded-tl-md rounded-tr-md"
            class:bg-base-100={element.isActive}
            class:tab-active={element.isActive}
            class:text-primary={element.isActive}
            style={`max-width: ${getTabMaxWidth(element)};`}
          >
            <span
              class="flex-none flex items-center justify-center"
              style="width:16px;height:16px;color:{badge.color};line-height:1;"
            >
              <i class="{badge.icon} text-[15px]"></i>
            </span>
            <span class="truncate tracking-wider flex-grow text-left">
              {element.displayTitle || $_('Untitled')}
              {#if element.isDirty}
                <span class="ml-2 text-[9px] uppercase tracking-[0.2em] text-amber-400">•</span>
              {/if}
              {#if element.suffix}
                <span class="ml-1 text-[10px] opacity-50">— {element.suffix}</span>
              {/if}
              {#if true}
                {@const badge = getEphemeralBadge(element)}

                {#if badge}
                  <span
                    class="ml-2 text-[9px] uppercase tracking-[0.18em] px-1.5 py-0.5 rounded
                      {badge.tone === 'danger'
                      ? 'bg-rose-500/25 text-rose-200'
                      : badge.tone === 'warning'
                        ? 'bg-amber-500/20 text-amber-200'
                        : 'bg-primary/20 text-[var(--accent-text)]'}"
                    title={`${$_('Expires at')}: ${badge.deadlineLabel}${
                      typeof badge.readsLeft === 'number'
                        ? ` | ${$_('Reads left')}: ${Math.max(0, badge.readsLeft)}`
                        : ''
                    }${
                      typeof badge.writesLeft === 'number'
                        ? ` | ${$_('Writes left')}: ${Math.max(0, badge.writesLeft)}`
                        : ''
                    }`}
                  >
                    {badge.isExpired ? $_('Expired') : `${badge.label} ${$_('...left')}`}
                  </span>
                {/if}
              {/if}
            </span>
            {#if element.isActive}
              <div
                class="flex items-center gap-1 text-[9px] uppercase tracking-[0.2em] text-base-content/40"
              >
                {#if element.isSaving}
                  <i
                    class="ph-light ph-spinner-gap animate-spin text-[12px] text-[var(--accent-text)]"
                  ></i>
                  <span>{$_('Saving')}</span>
                {:else if !element.isDirty}
                  <!-- <i class="ph-light ph-check-circle text-[12px] text-[var(--accent-text)]"></i>
                  <span>{$_('Synced')}</span> -->
                {/if}
              </div>
            {/if}
            <!-- <div
              onclick={(e) => handleCloseTab(e, element)}
              class="opacity-0 group-hover:opacity-40 hover:!opacity-100 hover:text-error transition-all p-1"
            > -->
            <div
              onclick={(e) => handleCloseTab(e, element)}
              class="hover:text-error transition-all p-1 group-hover:opacity-100"
              class:opacity-0={!element.isActive}
              class:opacity-100={element.isActive}
            >
              <i class="ph-bold ph-x text-[10px]"></i>
            </div>
            {#if element.isActive}
              <div
                class="absolute bottom-0 left-0 right-0 h-[2px] bg-primary animate-in fade-in slide-in-from-bottom-1"
              ></div>
            {/if}
          </button>
        </ContextMenu>
      {/each}
    </div>

    <NavigationTabContextMenu
      bind:__show={_contextMenuOpen}
      __x={_contextMenuX}
      __y={_contextMenuY}
      __tab={_contextMenuTab}
    />
  </div>
</div>

<style>
  .no-scrollbar::-webkit-scrollbar {
    display: none;
  }
  .no-scrollbar {
    -ms-overflow-style: none;
    scrollbar-width: none;
  }

  @media (max-width: 768px) {
    .tablist-header {
      height: 44px;
      padding-left: 4px;
      padding-right: 4px;
    }
    .tablist-scroll button {
      min-width: 96px;
      padding-left: 10px;
      padding-right: 10px;
      gap: 8px;
      font-size: 12px;
    }
  }
</style>
