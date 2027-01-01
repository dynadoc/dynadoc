<!--
 Copyright (C) 2024 Dashmake Inc.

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
<!-- DiskFolder.svelte: the folder of the user's file, once the user has opened it to the app -->
<script lang="ts">
  import { _ } from 'svelte-i18n'
  import toast from 'svelte-hot-french-toast'
  import DiskExplorer from './DiskExplorer.svelte'

  let { folder } = $props<{ folder: string }>()

  let chosen = $state('')
  let readable = $state<boolean | null>(null)
  const _shown = $derived(chosen || folder)

  // Another document: back to its own folder.
  $effect(() => {
    void folder
    chosen = ''
  })

  $effect(() => {
    const path = _shown
    let current = true
    readable = null
    void canRead(path).then((ok) => {
      if (current) readable = ok
    })
    return () => (current = false)
  })

  async function canRead(path: string): Promise<boolean> {
    try {
      await window.api.readDir(path, {})
      return true
    } catch {
      return false
    }
  }

  /** The app reads only what the user chose: the folder is asked for once, then remembered. */
  async function choose(): Promise<void> {
    const path = await window.api.openDialogDirectory({ defaultPath: folder })
    if (!path) return
    if (!(await canRead(path))) {
      toast.error($_('This folder cannot be shown. Choose a smaller one.'))
      return
    }
    chosen = path
    readable = true
  }
</script>

<h3>{$_('Folder on this computer')}</h3>
{#if readable}
  {#key _shown}
    <DiskExplorer __rootPath={_shown} __rootParentPath="" />
  {/key}
{:else if readable === false}
  <div class="closed-folder">
    <p class="place" title={folder}>{folder}</p>
    <p>{$_('This document is saved here. Show the folder to work with its other files.')}</p>
    <button type="button" class="btn btn-sm" onclick={choose}>
      <i class="ph-light ph-folder-open" aria-hidden="true"></i>
      {$_('Show this folder')}
    </button>
  </div>
{/if}

<style>
  h3 {
    margin: 0;
    padding: 6px 12px;
    color: var(--color-base-content);
    font-size: 12px;
    font-weight: 600;
  }

  .closed-folder {
    padding: 0 12px 12px;
    color: color-mix(in srgb, var(--color-base-content) 70%, transparent);
    font-size: 12px;
    line-height: 1.45;
  }

  .closed-folder p {
    margin: 0 0 8px;
  }

  .place {
    overflow: hidden;
    color: var(--color-base-content);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
