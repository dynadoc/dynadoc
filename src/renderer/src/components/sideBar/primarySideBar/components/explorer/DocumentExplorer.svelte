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
-->
<!-- DocumentExplorer.svelte -->
<script lang="ts">
  import { _ } from 'svelte-i18n'
  import { rootOf } from '../../../../../services/document/documentFileMenu'
  import { _$_documentEditorsList } from '../../../../../stores/editor.store'
  import DocumentFiles from '../../../../app/documentFiles/DocumentFiles.svelte'

  const activeEntry = _$_documentEditorsList.getActive()
  const _root = $derived.by(() => {
    void $_$_documentEditorsList // its name changes when it is saved
    return rootOf($activeEntry)
  })
</script>

{#if _root}
  <h3>{$_('Files of this document')}</h3>
  <DocumentFiles root={_root.root} name={_root.name} />
{/if}

<style>
  h3 {
    margin: 0;
    padding: 6px 12px;
    color: var(--color-base-content);
    font-size: 12px;
    font-weight: 600;
  }
</style>
