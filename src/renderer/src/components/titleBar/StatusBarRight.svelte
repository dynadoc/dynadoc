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
<script lang="ts">
  /** How the document is shown. Only what its kind has is there. */
  import { _ } from 'svelte-i18n'
  import Notices from '../statusBar/Notices.svelte'
  import {
    _$_activePrimarySidebarItem,
    _$_activeSecondarySidebarItem,
    _$_primarySidebarVisible,
    _$_secondarySidebarVisible
  } from '../../stores/common.store'
  import { _$_activeDocKind } from '../../stores/docKind.store'
  import {
    _$_isEyeProtection,
    _$_isSlideSorter,
    _$_readingView,
    _$_reviewTab,
    _$_slideNotes
  } from '../../stores/documentView.store'
  import { _$_wysiwygEditorsList } from '../../stores/editor.store'
  import {
    openReading,
    setPaginated,
    setSlideView,
    toggleComments,
    toggleNotes,
    togglePane,
    togglePaper
  } from '../../services/view/documentView'
  import { GenericFormatingEditorCommands } from '../common/actions/formatting/commands/GenericFormatingEditorCommands.svelte'

  const _entryStore = _$_wysiwygEditorsList.getActive()
  const _isPaginated = $derived(!!$_entryStore?.paginationOptions?.enabled)
  const _isSlides = $derived($_$_activeDocKind === 'slides')
  const _isText = $derived(['writer', 'form', 'meeting'].includes($_$_activeDocKind ?? ''))
  const _isOutline = $derived(
    $_$_primarySidebarVisible && $_$_activePrimarySidebarItem === 'outline'
  )
  const _isComments = $derived(
    _isSlides
      ? $_$_slideNotes === 'comments'
      : $_$_secondarySidebarVisible &&
          $_$_activeSecondarySidebarItem === 'review' &&
          $_$_reviewTab === 'comments'
  )
</script>

{#snippet button(icon: string, label: string, onclick: () => unknown, isOn?: boolean)}
  <button
    type="button"
    class="status-button"
    title={$_(label)}
    aria-label={$_(label)}
    aria-pressed={isOn}
    {onclick}
  >
    <i class="ph-bold {icon}"></i>
  </button>
{/snippet}

<!-- A click leaves the cursor in the text. -->
<div
  class="status-group"
  role="toolbar"
  tabindex="-1"
  aria-label={$_('View')}
  onmousedown={(event) => event.preventDefault()}
>
  {#if _isText}
    {@render button('ph-layout', 'Print Layout', () => setPaginated(true), _isPaginated)}
  {/if}
  {#if _isText || _isSlides}
    {@render button('ph-list-dashes', 'Outline View', () => togglePane('outline'), _isOutline)}
  {/if}
  {#if $_$_activeDocKind && !['file', 'pdf', 'design'].includes($_$_activeDocKind)}
    {@render button(
      $_$_isEyeProtection ? 'ph-eye' : 'ph-eye-closed',
      'Eye Protection',
      () => togglePaper('green'),
      $_$_isEyeProtection
    )}
  {/if}
  {#if _isText}
    {@render button('ph-person-arms-spread', 'Check Accessibility', () =>
      GenericFormatingEditorCommands.accessibilityCheck()
    )}
  {/if}
  <Notices />

  {#if _isText || _isSlides}
    <span class="status-line"></span>
    {#if _isSlides}
      {@render button('ph-note-blank', 'Notes', toggleNotes, $_$_slideNotes === 'notes')}
    {/if}
    {@render button('ph-chat-centered-text', 'Comments', toggleComments, _isComments)}
    <span class="status-line"></span>
    {#if _isSlides}
      {@render button(
        'ph-monitor',
        'Normal View',
        () => setSlideView('normal'),
        !$_$_isSlideSorter
      )}
      {@render button(
        'ph-squares-four',
        'Slide Sorter',
        () => setSlideView('sorter'),
        $_$_isSlideSorter
      )}
    {/if}
    {@render button('ph-book-open-text', 'Reading View', () => openReading(1), !!$_$_readingView)}
    {@render button('ph-monitor-play', 'Start Slideshow', () =>
      GenericFormatingEditorCommands.startPresentation('current')
    )}
  {/if}
</div>
