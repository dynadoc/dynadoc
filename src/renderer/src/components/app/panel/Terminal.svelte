<!--
 Copyright (C) 2025 Dashmake Inc.

 This file is part of DDoc Office.

 DDoc Office is free software: you can redistribute it and/or modify
 it under the terms of the GNU General Public License as published by
 the Free Software Foundation, either version 3 of the License, or
 (at your option) any later version.

 DDoc Office is distributed in the hope that it will be useful,
 but WITHOUT ANY WARRANTY; without even the implied warranty of
 MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 GNU General Public License for more details.

 You should have received a copy of the GNU General Public License
 along with DDoc Office.  If not, see <https://www.gnu.org/licenses/>.
-->

<script lang="ts">
  import { _ } from 'svelte-i18n'
  import { onMount, tick } from 'svelte'
  import { get } from 'svelte/store'
  import toast from 'svelte-hot-french-toast'
  import '@xterm/xterm/css/xterm.css'
  import * as Terminals from '../../../services/terminal/terminalSessions'
  import { _$_terminalRequests } from '../../../stores/terminal.store'
  import { _$_terminalVisible } from '../../../stores/common.store'
  import { _$_documentEditorsList } from '../../../stores/editor.store'
  import { _$_resolvedTheme } from '../../../stores/theme.store'
  import { openConfirmModal } from '../../../stores/confirmModal.store'
  import { isMacPlatform } from '../../../services/save/saveShortcut'

  const { _$_terminals } = Terminals
  const isMac = isMacPlatform(navigator)
  const keys = (mac: string, other: string): string => (isMac ? mac : other)

  let maximized = $state(false)
  let ready = $state(false)
  let finding = $state(false)
  let query = $state('')
  let found = $state(true)
  let findInput = $state<HTMLInputElement | null>(null)
  let renaming = $state<string | null>(null)
  let dropping = $state<string | null>(null)

  let active = $derived($_$_terminals.active)
  let isSplit = $derived($_$_terminals.panes.length > 1)

  /** The folder of the saved document; a new one has none yet. */
  function documentFolder(): string | undefined {
    const document = get(_$_documentEditorsList.getActive())?.document
    if (!document) return undefined
    const { cachePath, cacheDirPath } = document
    const inside = (folder?: string): boolean => !!folder && file.startsWith(folder)
    const file = document.parentPath || document.path || ''
    if (!file || inside(cachePath) || inside(cacheDirPath)) return undefined
    return file
  }

  async function confirmEnd(targets: string[]): Promise<boolean> {
    const programs = await Terminals.running(targets)
    if (!programs.length) return true
    return openConfirmModal({
      title: $_('A program is still running'),
      message: $_('Closing the terminal stops {programs}.', {
        values: { programs: [...new Set(programs)].join(', ') }
      }),
      confirmText: $_('Stop and close'),
      cancelText: $_('Cancel'),
      destructive: true
    })
  }

  async function closeTab(key: string): Promise<void> {
    if (await confirmEnd([key])) Terminals.close(key)
    else Terminals.focus()
  }

  async function closeAll(): Promise<void> {
    if (await confirmEnd($_$_terminals.sessions.map((session) => session.key))) Terminals.closeAll()
    else Terminals.focus()
  }

  function toggleSplit(): void {
    if (isSplit) Terminals.unsplit()
    else Terminals.create({ folder: documentFolder(), beside: true })
  }

  async function pasteText(key: string | null, text: string): Promise<void> {
    if (Terminals.runsOnPaste(key, text)) {
      const lines = text.trimEnd().split(/\r\n|\r|\n/)
      const shown = lines.slice(0, 6).join('\n') + (lines.length > 6 ? '\n…' : '')
      const yes = await openConfirmModal({
        title: $_('Paste {count} lines?', { values: { count: lines.length } }),
        message: `${$_('The terminal runs each line as soon as it is pasted.')}\n\n${shown}`,
        confirmText: $_('Paste'),
        cancelText: $_('Cancel')
      })
      if (!yes) return Terminals.focus()
    }
    Terminals.paste(key, text)
  }

  function onPaste(event: ClipboardEvent, key: string): void {
    const text = event.clipboardData?.getData('text/plain') || ''
    event.preventDefault()
    event.stopPropagation()
    void pasteText(key, text)
  }

  const quoted = (path: string): string => {
    if (!isMac && navigator.platform.startsWith('Win')) {
      return /[^\w\\/:.-]/.test(path) ? `'${path.replace(/'/g, "''")}'` : path
    }
    return /[^\w/.@%+=:,-]/.test(path) ? `'${path.replace(/'/g, `'\\''`)}'` : path
  }

  function onDrop(event: DragEvent, key: string): void {
    event.preventDefault()
    event.stopPropagation()
    dropping = null
    const inner = event.dataTransfer?.getData('application/x-ddoc-tree-item')
    const files = [...(event.dataTransfer?.files || [])]
      .map((file) => (window.api as any)?.getFilePath?.(file) as string)
      .filter(Boolean)
    const paths = files.length ? files : inner ? [inner] : []
    Terminals.activate(key)
    if (paths.length) Terminals.paste(key, paths.map(quoted).join(' ') + ' ')
  }

  async function openFind(): Promise<void> {
    finding = true
    await tick()
    findInput?.focus()
    findInput?.select()
  }

  function closeFind(): void {
    finding = false
    Terminals.endFind()
  }

  const findIn = (direction: 'next' | 'previous', incremental = false): void => {
    found = Terminals.find(active, query, direction, incremental)
  }

  function onFindKey(event: KeyboardEvent): void {
    event.stopPropagation()
    if (event.key === 'Escape') closeFind()
    else if (event.key === 'Enter') findIn(event.shiftKey ? 'previous' : 'next')
    else return
    event.preventDefault()
  }

  function openMenu(event: MouseEvent, key: string): void {
    event.preventDefault()
    Terminals.touch(key)
    const items = [
      {
        label: $_('Copy'),
        group: 0,
        icon: 'ph-light ph-copy',
        shortcut: keys('⌘C', 'Ctrl+Shift+C'),
        disabled: !Terminals.hasSelection(key),
        action: () => void Terminals.copy(key).then(Terminals.focus)
      },
      {
        label: $_('Paste'),
        group: 0,
        icon: 'ph-light ph-clipboard-text',
        shortcut: keys('⌘V', 'Ctrl+V'),
        action: async () => void pasteText(key, await navigator.clipboard.readText())
      },
      {
        label: $_('Select All'),
        group: 0,
        icon: 'ph-light ph-selection-all',
        action: () => Terminals.selectAll(key)
      },
      {
        label: $_('Find'),
        icon: 'ph-light ph-magnifying-glass',
        shortcut: keys('⌘F', 'Ctrl+F'),
        group: 1,
        action: () => void openFind()
      },
      {
        label: $_('Clear'),
        icon: 'ph-light ph-broom',
        shortcut: isMac ? '⌘K' : undefined,
        group: 1,
        action: () => {
          Terminals.clear(key)
          Terminals.focus()
        }
      },
      {
        label: $_('Larger text'),
        icon: 'ph-light ph-magnifying-glass-plus',
        shortcut: keys('⌘+', 'Ctrl++'),
        group: 2,
        action: () => Terminals.setFontSize(1)
      },
      {
        label: $_('Smaller text'),
        icon: 'ph-light ph-magnifying-glass-minus',
        shortcut: keys('⌘-', 'Ctrl+-'),
        group: 2,
        action: () => Terminals.setFontSize(-1)
      },
      {
        label: $_('Close terminal'),
        icon: 'ph-light ph-x',
        group: 3,
        action: () => void closeTab(key)
      }
    ]
    window.dispatchEvent(new CustomEvent('show-web-menu', { detail: items }))
  }

  function onTabKey(event: KeyboardEvent, index: number): void {
    const { sessions } = $_$_terminals
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (step) {
      event.preventDefault()
      const next = (index + step + sessions.length) % sessions.length
      Terminals.activate(sessions[next].key)
      void tick().then(() => document.getElementById(`terminal-tab-${sessions[next].key}`)?.focus())
    } else if (event.key === 'Delete') void closeTab(sessions[index].key)
    else if (event.key === 'F2') renaming = sessions[index].key
  }

  function onRename(event: KeyboardEvent & { currentTarget: HTMLInputElement }): void {
    event.stopPropagation()
    if (event.key === 'Enter') event.currentTarget.blur()
    if (event.key === 'Escape') renaming = null
  }

  const takeFocus = (node: HTMLInputElement): void => {
    node.focus()
    node.select()
  }

  Terminals.connect({
    notify: (notice) =>
      notice.kind === 'error'
        ? toast.error(notice.message, { duration: 8000 })
        : toast($_('This folder was not found. The terminal opened in your home folder.')),
    onKey: () => void openFind(),
    onEmpty: () => {
      maximized = false
      finding = false
      _$_terminalVisible.set(false)
    },
    messages: {
      ended: $_('The shell ended (code {code}).', { values: { code: '{code}' } }),
      failed: $_('The shell could not start.'),
      restart: $_('Press Enter to start it again.')
    }
  })

  $effect(() => Terminals.applyColours($_$_resolvedTheme))

  $effect(() => {
    if (!ready || !$_$_terminalRequests.length) return
    const requests = get(_$_terminalRequests)
    _$_terminalRequests.set([])
    for (const { folder, text } of requests) {
      const current = text && !folder ? get(_$_terminals).active : null
      if (current) Terminals.paste(current, text as string)
      else Terminals.create({ folder: folder || documentFolder(), text })
    }
  })

  onMount(async () => {
    // Letters measured before the font is there leave gaps between them.
    await document.fonts?.load?.('12px "IBM Plex Mono"').catch(() => {})
    Terminals.applyColours(get(_$_resolvedTheme))
    ready = true
    if (!get(_$_terminals).sessions.length && !get(_$_terminalRequests).length) {
      Terminals.create({ folder: documentFolder() })
    }
  })
</script>

<svelte:window
  onkeydown={(event) => {
    if (
      event.key === 'Escape' &&
      maximized &&
      !(event.target as Element).closest?.('.terminal-panel')
    ) {
      maximized = false
    }
  }}
/>

<section class="terminal-panel" class:maximized aria-label={$_('Terminal')}>
  <header>
    <div class="tabs" role="tablist" aria-label={$_('Terminals')}>
      {#each $_$_terminals.sessions as session, index (session.key)}
        <div
          class="tab"
          class:active={session.key === active}
          class:shown={$_$_terminals.panes.includes(session.key)}
          class:ended={session.state === 'ended' || session.state === 'failed'}
        >
          {#if renaming === session.key}
            <input
              class="rename"
              value={session.name}
              aria-label={$_('Rename')}
              use:takeFocus
              onkeydown={onRename}
              onblur={(event) => {
                if (renaming) Terminals.rename(session.key, event.currentTarget.value)
                renaming = null
              }}
            />
          {:else}
            <button
              id="terminal-tab-{session.key}"
              type="button"
              role="tab"
              class="name"
              aria-selected={session.key === active}
              tabindex={session.key === active ? 0 : -1}
              title={session.folder}
              onclick={() => Terminals.activate(session.key)}
              ondblclick={() => (renaming = session.key)}
              onauxclick={(event) => event.button === 1 && closeTab(session.key)}
              onkeydown={(event) => onTabKey(event, index)}
            >
              <i class="ph-light ph-terminal-window" aria-hidden="true"></i>
              <span class="label">{session.name}</span>
              {#if session.unseen}<span class="dot" title={$_('New output')}></span>{/if}
            </button>
          {/if}
          <button
            type="button"
            class="close"
            title={$_('Close')}
            aria-label={$_('Close {name}', { values: { name: session.name } })}
            onclick={() => closeTab(session.key)}
          >
            <i class="ph-bold ph-x" aria-hidden="true"></i>
          </button>
        </div>
      {/each}
      <button
        type="button"
        class="tool"
        title={$_('New terminal')}
        aria-label={$_('New terminal')}
        onclick={() => Terminals.create({ folder: documentFolder() })}
      >
        <i class="ph-light ph-plus" aria-hidden="true"></i>
      </button>
    </div>

    <div class="tools">
      <button
        type="button"
        class="tool"
        class:on={finding}
        title="{$_('Find')} ({keys('⌘F', 'Ctrl+F')})"
        aria-label={$_('Find')}
        onclick={() => (finding ? closeFind() : openFind())}
      >
        <i class="ph-light ph-magnifying-glass" aria-hidden="true"></i>
      </button>
      <button
        type="button"
        class="tool"
        class:on={isSplit}
        title={isSplit ? $_('Show one terminal') : $_('Split')}
        aria-label={isSplit ? $_('Show one terminal') : $_('Split')}
        onclick={toggleSplit}
      >
        <i class="ph-light ph-columns" aria-hidden="true"></i>
      </button>
      <button
        type="button"
        class="tool"
        title={$_('Clear')}
        aria-label={$_('Clear')}
        onclick={() => {
          Terminals.clear(active)
          Terminals.focus()
        }}
      >
        <i class="ph-light ph-broom" aria-hidden="true"></i>
      </button>
      <button
        type="button"
        class="tool danger"
        title={$_('Close all terminals')}
        aria-label={$_('Close all terminals')}
        onclick={closeAll}
      >
        <i class="ph-light ph-trash" aria-hidden="true"></i>
      </button>
      <span class="line"></span>
      <button
        type="button"
        class="tool"
        title={maximized ? $_('Restore') : $_('Enlarge')}
        aria-label={maximized ? $_('Restore') : $_('Enlarge')}
        onclick={() => {
          maximized = !maximized
          Terminals.focus()
        }}
      >
        <i class="ph-light {maximized ? 'ph-arrows-in' : 'ph-arrows-out'}" aria-hidden="true"></i>
      </button>
      <button
        type="button"
        class="tool"
        title={`${$_('Hide')} (Ctrl+\`)`}
        aria-label={$_('Hide')}
        onclick={() => _$_terminalVisible.set(false)}
      >
        <i class="ph-light ph-caret-down" aria-hidden="true"></i>
      </button>
    </div>
  </header>

  <div class="panes">
    {#if finding}
      <div class="find" role="search">
        <input
          bind:this={findInput}
          bind:value={query}
          class:none={query && !found}
          placeholder={$_('Find')}
          aria-label={$_('Find')}
          oninput={() => findIn('next', true)}
          onkeydown={onFindKey}
        />
        <button
          type="button"
          class="tool"
          title={$_('Previous')}
          aria-label={$_('Previous')}
          onclick={() => findIn('previous')}
        >
          <i class="ph-light ph-caret-up" aria-hidden="true"></i>
        </button>
        <button
          type="button"
          class="tool"
          title={$_('Next')}
          aria-label={$_('Next')}
          onclick={() => findIn('next')}
        >
          <i class="ph-light ph-caret-down" aria-hidden="true"></i>
        </button>
        <button
          type="button"
          class="tool"
          title={$_('Close')}
          aria-label={$_('Close')}
          onclick={closeFind}
        >
          <i class="ph-light ph-x" aria-hidden="true"></i>
        </button>
      </div>
    {/if}
    {#if ready}
      {#each $_$_terminals.panes as key (key)}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="pane"
          class:dropping={dropping === key}
          class:dim={isSplit && key !== active}
          onfocusin={() => Terminals.touch(key)}
          onpastecapture={(event) => onPaste(event, key)}
          oncontextmenu={(event) => openMenu(event, key)}
          ondragover={(event) => {
            event.preventDefault()
            event.stopPropagation()
            dropping = key
          }}
          ondragleave={() => (dropping = null)}
          ondrop={(event) => onDrop(event, key)}
        >
          <div class="screen" use:Terminals.attach={key}></div>
        </div>
      {/each}
    {/if}
  </div>
</section>

<style>
  .terminal-panel {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--panel);
    color: var(--text);
    border-top: 1px solid var(--line);
  }
  .terminal-panel.maximized {
    position: fixed;
    inset: 36px 0 0;
    height: auto;
    z-index: 400;
  }
  header {
    display: flex;
    align-items: stretch;
    justify-content: space-between;
    gap: 8px;
    height: 32px;
    flex: none;
    padding: 0 6px;
    background: var(--chrome, var(--panel));
    border-bottom: 1px solid var(--line);
  }
  .tabs,
  .tools {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .tabs {
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .tabs::-webkit-scrollbar {
    display: none;
  }
  .tools {
    flex: none;
  }
  .tab {
    position: relative;
    display: flex;
    align-items: center;
    flex: none;
    height: 26px;
    border-radius: 5px;
    color: var(--muted);
    font-size: 12px;
  }
  .tab:hover {
    background: var(--hover);
  }
  .tab.shown {
    color: var(--text);
  }
  .tab.active {
    background: var(--hover);
    color: var(--accent-text);
  }
  .tab.ended .label {
    text-decoration: line-through;
  }
  .name {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 100%;
    padding: 0 2px 0 8px;
  }
  .label {
    max-width: 150px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent);
  }
  .rename {
    width: 130px;
    height: 22px;
    margin: 0 4px;
    padding: 0 6px;
    border: 1px solid var(--accent);
    border-radius: 4px;
    background: var(--panel);
    color: var(--text);
    font-size: 12px;
    outline: none;
  }
  .close {
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    margin-right: 4px;
    border-radius: 4px;
    font-size: 9px;
    opacity: 0;
  }
  .tab:hover .close,
  .tab.active .close,
  .close:focus-visible {
    opacity: 1;
  }
  .close:hover {
    background: var(--line);
    color: var(--text);
  }
  .tool {
    display: grid;
    place-items: center;
    flex: none;
    width: 26px;
    height: 26px;
    border-radius: 5px;
    color: var(--muted);
    font-size: 15px;
  }
  .tool:hover,
  .tool.on {
    background: var(--hover);
    color: var(--accent-text);
  }
  .tool.danger:hover {
    color: #d9364f;
  }
  button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .line {
    width: 1px;
    height: 16px;
    margin: 0 4px;
    background: var(--line);
  }
  .panes {
    position: relative;
    display: flex;
    flex: 1;
    min-height: 0;
  }
  .pane {
    flex: 1 1 0;
    min-width: 0;
    padding: 8px 4px 4px 12px;
  }
  .pane + .pane {
    border-left: 1px solid var(--line);
  }
  .pane.dim .screen {
    opacity: 0.65;
  }
  .pane.dropping {
    box-shadow: inset 0 0 0 2px var(--accent);
  }
  .screen {
    height: 100%;
    overflow: hidden;
  }
  .find {
    position: absolute;
    top: 6px;
    right: 18px;
    z-index: 20;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--panel);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.18);
  }
  .find input {
    width: 190px;
    height: 26px;
    padding: 0 8px;
    border: 1px solid var(--line);
    border-radius: 5px;
    background: var(--field, var(--panel));
    color: var(--text);
    font-size: 12px;
    outline: none;
  }
  .find input:focus {
    border-color: var(--accent);
  }
  .find input.none {
    border-color: #d9364f;
  }
  /* Black by default, and seen under the last line: lines rarely fill the height. */
  .terminal-panel :global(.xterm .xterm-viewport) {
    background-color: transparent;
  }
  .terminal-panel :global(.xterm) {
    height: 100%;
  }
</style>
