<script lang="ts">
  import { _ } from 'svelte-i18n'
  import { DocumentModel } from '../../../models/Document'
  import { _$_currentView } from '../../../stores/common.store'
  import { _$_documentEditorsList } from '../../../stores/editor.store'
  import { openFileBackstage } from '../../../stores/fileBackstage.store'
  import { toggleDrawer } from '../../../stores/mobileView.store'
  import { openShareModal } from '../../../stores/shareModal.store'
  import { goToHomeScreen } from '../../../utils/common.utils'
  import { fileIcon } from '../../../services/document/fileIcon'
  import EditorCommonUtils from '../../../utils/common.utils'
  import Platform from '../../../libs/platform'
  import { newMenuItems } from '../documentFiles/newMenu'
  import AuthMenu from '../../common/auth/AuthMenu.svelte'
  import MobileSheet from './MobileSheet.svelte'

  const activeEntry = _$_documentEditorsList.getActive()
  const _isEditing = $derived($_$_currentView === 'editor' && Boolean($activeEntry))
  const _tabs = $derived(
    ($_$_documentEditorsList ?? []).map((entry) => DocumentModel.toNavigationTab(entry))
  )
  const _title = $derived(_tabs.find((tab) => tab.isActive)?.title)
  let _sheet = $state<'documents' | 'account' | null>(null)
  const close = (): void => {
    _sheet = null
  }

  function openTab(id: string): void {
    _$_documentEditorsList.setActive(id)
    _$_currentView.set('editor')
    close()
  }

  async function closeTab(id: string): Promise<void> {
    const entry = _$_documentEditorsList.getItem(id)
    // The web saves by itself.
    if (Platform.isDesktopPlatform && !(await EditorCommonUtils.confirmCloseIfUnsaved(entry))) {
      return
    }
    _$_documentEditorsList.closeTab(id)
  }

  function share(): void {
    const document = $activeEntry?.document
    if (!document?.path) return
    void openShareModal({
      path: document.path,
      name: document.name || 'Document',
      source: 'disk',
      targetType: 'document',
      docUuid: document.uuid
    })
  }
</script>

{#snippet tool(icon: string, label: string, action: () => void)}
  <button type="button" class="mt-tool" aria-label={$_(label)} onclick={action}>
    <i class="ph-light {icon}"></i>
  </button>
{/snippet}

<div class="mobile-top-bar">
  {#if $_$_currentView !== 'home'}
    {@render tool('ph-house', 'Home', goToHomeScreen)}
  {/if}
  {@render tool('ph-sidebar-simple', 'Left Sidebar', () => toggleDrawer('left'))}

  <button
    type="button"
    class="mt-title"
    aria-haspopup="dialog"
    disabled={!_tabs.length}
    onclick={() => (_sheet = 'documents')}
  >
    <span>{(_isEditing && _title) || $_('ddoc-office')}</span>
    {#if _tabs.length}
      <span class="mt-count">{_tabs.length}</span>
      <i class="ph-bold ph-caret-down"></i>
    {/if}
  </button>

  {#if _isEditing}
    {@render tool('ph-share-network', 'Share', share)}
  {:else}
    {@render tool('ph-user-circle', 'Account', () => (_sheet = 'account'))}
  {/if}
  {@render tool('ph-squares-four', 'Right Sidebar', () => toggleDrawer('right'))}
  {#if _isEditing}
    {@render tool('ph-list', 'File', openFileBackstage)}
  {/if}
</div>

{#if _sheet === 'documents'}
  <MobileSheet title={$_('Documents')} onClose={close}>
    {#each _tabs as tab, index (`${tab.id}-${index}`)}
      {@const { icon, color } = fileIcon(tab.documentExtension, tab.documentContentType)}
      <div class="mt-row" class:is-active={tab.isActive}>
        <button type="button" onclick={() => openTab(tab.id)}>
          <i class={icon} style:color></i>
          <span>
            {tab.title || $_('Untitled')}
            {#if tab.isChild}<small>{tab.documentName}</small>{/if}
          </span>
        </button>
        <button
          type="button"
          class="mt-close"
          aria-label={$_('Close')}
          onclick={() => closeTab(tab.id)}
        >
          <i class="ph-bold ph-x"></i>
        </button>
      </div>
    {/each}
    <hr />
    {#each newMenuItems() as item (item.label)}
      <div class="mt-row">
        <button
          type="button"
          onclick={() => {
            close()
            void item.run()
          }}
        >
          <i class="ph-light {item.icon}"></i>
          <span>{item.label}</span>
        </button>
      </div>
    {/each}
  </MobileSheet>
{:else if _sheet === 'account'}
  <MobileSheet title={$_('Account')} onClose={close}><AuthMenu /></MobileSheet>
{/if}

<style>
  .mobile-top-bar {
    display: flex;
    align-items: center;
    height: calc(48px + env(safe-area-inset-top));
    padding: env(safe-area-inset-top) max(4px, env(safe-area-inset-right)) 0
      max(4px, env(safe-area-inset-left));
    border-bottom: 1px solid var(--color-base-300);
    background: var(--color-base-100);
    color: var(--color-base-content);
  }
  button {
    border: 0;
    background: none;
    color: inherit;
  }
  .mt-tool {
    display: grid;
    flex: none;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 8px;
    font-size: 21px;
  }
  .mt-tool:active {
    background: var(--color-base-200);
  }
  .mt-title {
    display: flex;
    flex: 1;
    gap: 6px;
    align-items: center;
    min-width: 0;
    height: 44px;
    padding: 0 6px;
    font-size: 15px;
    font-weight: 600;
  }
  .mt-title > span:first-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mt-title i {
    font-size: 10px;
    opacity: 0.6;
  }
  .mt-count {
    flex: none;
    min-width: 18px;
    padding: 0 4px;
    border: 1px solid currentcolor;
    border-radius: 5px;
    font-size: 11px;
    line-height: 16px;
    opacity: 0.6;
  }
  .mt-row {
    display: flex;
    border-radius: 8px;
  }
  .mt-row.is-active {
    background: var(--color-base-200);
    font-weight: 600;
  }
  .mt-row > button {
    display: flex;
    flex: 1;
    gap: 12px;
    align-items: center;
    min-width: 0;
    min-height: 48px;
    padding: 0 10px;
    font-size: 15px;
    text-align: left;
  }
  .mt-row > button > i {
    flex: none;
    font-size: 20px;
  }
  .mt-row > button > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small {
    display: block;
    overflow: hidden;
    font-size: 12px;
    font-weight: 400;
    opacity: 0.6;
    text-overflow: ellipsis;
  }
  hr {
    margin: 6px 10px;
    border: 0;
    border-top: 1px solid var(--color-base-300);
  }
  .mt-row > .mt-close {
    flex: none;
    justify-content: center;
    width: 48px;
  }
  .mt-row > .mt-close > i {
    font-size: 13px;
  }
</style>
