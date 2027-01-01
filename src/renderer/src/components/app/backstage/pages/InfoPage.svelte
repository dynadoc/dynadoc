<!-- What the open document is, where it is, and how long it is. -->
<script lang="ts">
  import { _, locale } from 'svelte-i18n'
  import type { DocumentEditorModel } from '../../../../models/Document'
  import { CustomSpreadsheetExtensionProps } from '../../../../extensions/tiptap/CustomSpreadsheetExtension/utils/common.utils'
  import { _$_wysiwygEditorsList } from '../../../../stores/editor.store'
  import type { ImportFidelityReport } from '../../../../services/conversion/importFidelity'
  import { showImportFidelityReport } from '../../../../services/conversion/importFidelityToast'
  import { loadImportReports } from '../../../../services/conversion/importReportStore'
  import { save, savedPath, saveProtected } from '../../../../services/file/fileActions'
  import { baseName, folderOf, kindOf } from '../../../../services/file/recentDocuments'
  import { countText } from '../../../../services/file/countText'
  import {
    getDocumentLockInfo,
    getSaveSessionId
  } from '../../../../services/save/savePipeline.service'
  import { nodeApi } from '../../../../utils/shims/node'
  import EditorCommonUtils from '../../../../utils/common.utils'
  import FileCard from '../FileCard.svelte'
  import { formatBytes, formatDate, KIND_LOOK } from '../kinds'

  let {
    editor,
    cacheDir,
    isDesktop,
    run
  }: {
    editor: DocumentEditorModel
    cacheDir: string
    isDesktop: boolean
    run: (action: () => unknown) => void
  } = $props()

  const KIND_NAMES = {
    document: 'Document',
    sheet: 'Spreadsheet',
    slide: 'Presentation',
    design: 'Design',
    pdf: 'PDF',
    image: 'Image',
    web: 'Web page',
    secured: 'Protected document',
    other: 'File'
  }

  let size = $state<number | null>(null)
  let isElsewhere = $state(false)
  let isBehind = $state(false)
  let isCopied = $state(false)
  let reports = $state.raw<ImportFidelityReport[]>([])

  const doc = $derived(editor.document)
  const path = $derived(isDesktop ? savedPath(doc, cacheDir) : '')
  const name = $derived(path ? baseName(path) : doc?.name || $_('Untitled'))
  const kind = $derived(
    kindOf({
      id: '',
      name,
      path: path || doc?.path || '',
      contentType: doc?.info?.contentType ?? null
    })
  )
  const look = $derived(KIND_LOOK[kind])
  const count = $derived.by(() => {
    const wysiwyg = _$_wysiwygEditorsList.getActive2()
    // The cells of a sheet and the boxes of a slide are not in the text.
    if (!wysiwyg || (kind !== 'document' && kind !== 'secured')) return null
    const { doc: content } = wysiwyg.state
    return countText(content.textBetween(0, content.content.size, '\n', ' '), $locale || undefined)
  })

  $effect(() => {
    const current = editor
    const file = path
    const sheets: string[] = []
    _$_wysiwygEditorsList.getActive2()?.state.doc.descendants((node) => {
      const { src } = node.attrs
      if (node.type.name === CustomSpreadsheetExtensionProps.name && src) sheets.push(src)
    })
    let isCurrent = true
    size = null
    isElsewhere = false
    isBehind = false
    reports = []
    void (async () => {
      const [stat, lock, found, unsaved] = await Promise.all([
        file ? nodeApi.fsPromises.stat(file).catch(() => null) : null,
        isDesktop ? getDocumentLockInfo(current).catch(() => null) : null,
        loadImportReports(current.document?.path || '', [...new Set(sheets)]).catch(() => []),
        isDesktop ? EditorCommonUtils.findUnsaved([current]) : []
      ])
      if (!isCurrent) return
      size = stat?.size ?? null
      isElsewhere = !!lock?.sessionId && lock.sessionId !== getSaveSessionId()
      reports = found
      isBehind = unsaved.length > 0
    })()
    return () => {
      isCurrent = false
    }
  })

  async function copyPath(): Promise<void> {
    await EditorCommonUtils.copyToClipboard({ text: path })
    isCopied = true
    setTimeout(() => (isCopied = false), 1500)
  }

  const numbers = $derived(new Intl.NumberFormat($locale || undefined))
  const facts = $derived(
    [
      [$_('Type'), $_(KIND_NAMES[kind])],
      [$_('Size'), size === null ? '' : formatBytes(size, $locale || undefined)],
      [$_('Created'), formatDate(doc?.info?.createdAt, $locale || undefined)],
      [$_('Last change'), formatDate(doc?.info?.updatedAt, $locale || undefined)],
      [$_('Words'), count ? numbers.format(count.words) : ''],
      [$_('Characters'), count ? numbers.format(count.characters) : '']
    ].filter(([, value]) => value)
  )
</script>

<div class="head">
  <span class="tile" style:color={look.tile} style:background={look.tint}>
    <i class="ph-light ph-{look.icon}" aria-hidden="true"></i>
  </span>
  <div class="who">
    <h3>{name}</h3>
    <p>{path ? folderOf(path) : $_(isDesktop ? 'Not saved yet' : 'In your drive')}</p>
  </div>
</div>

{#if path}
  <div class="actions">
    <button type="button" onclick={() => window.api.openFile(folderOf(path))}>
      <i class="ph-light ph-folder-open" aria-hidden="true"></i>{$_('Show in folder')}
    </button>
    <button type="button" onclick={copyPath}>
      <i class="ph-light ph-{isCopied ? 'check' : 'copy'}" aria-hidden="true"></i>
      {$_(isCopied ? 'Copied' : 'Copy the path')}
    </button>
  </div>
{/if}

{#if isBehind}
  <p class="warning" role="status">
    <i class="ph-light ph-floppy-disk" aria-hidden="true"></i>
    <span>
      {$_(path ? 'Your last changes are not in the file yet.' : 'This document is in no file yet.')}
    </span>
    <button type="button" onclick={() => run(save)}>{$_('Save')}</button>
  </p>
{/if}
{#if isElsewhere}
  <p class="warning" role="status">
    <i class="ph-light ph-warning" aria-hidden="true"></i>
    {$_('This document may also be open in another window, or dynadoc was closed unexpectedly.')}
  </p>
{/if}

<dl>
  {#each facts as [label, value] (label)}
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  {/each}
</dl>

<div class="cards">
  <FileCard
    icon="shield-check"
    title={$_(doc?.isSecured ? 'Protected document' : 'Protect this document')}
    text={$_('Save a protected copy that only the people you choose can open.')}
    reason={doc?.isSecured ? $_('This document is already protected.') : ''}
    onclick={() => run(saveProtected)}
  />
  {#if reports.length}
    <FileCard
      icon="list-magnifying-glass"
      title={$_('Import report')}
      text={$_('See what changed when this file was imported.')}
      onclick={() => run(() => showImportFidelityReport(...reports))}
    />
  {/if}
</div>

<style>
  .head {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 14px;
  }
  .tile {
    display: grid;
    place-items: center;
    flex: none;
    width: 52px;
    height: 52px;
    border-radius: 12px;
    font-size: 27px;
  }
  .who {
    min-width: 0;
  }
  h3 {
    margin: 0;
    color: var(--text);
    font-size: 16px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .who p {
    margin: 2px 0 0;
    color: var(--muted);
    font-size: 12px;
    overflow-wrap: anywhere;
    user-select: text;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 16px;
  }
  .actions button {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 32px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    color: var(--text);
    font-size: 12.5px;
  }
  .actions button:hover {
    background: var(--hover);
  }
  .warning {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 16px;
    padding: 9px 12px;
    border-radius: 8px;
    background: var(--brand-tint-presentation);
    color: var(--text);
    font-size: 12.5px;
  }
  .warning span {
    flex: 1;
  }
  .warning button {
    color: var(--accent-text);
    font-weight: 600;
  }
  dl {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    gap: 14px 20px;
    margin: 0 0 20px;
    padding: 16px 0;
    border-block: 1px solid var(--line);
  }
  dt {
    color: var(--muted);
    font-size: 11.5px;
  }
  dd {
    margin: 2px 0 0;
    color: var(--text);
    font-size: 13px;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
    gap: 10px;
  }
</style>
