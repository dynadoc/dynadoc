<script lang="ts">
  import { _ } from 'svelte-i18n'
  import { onMount, onDestroy } from 'svelte'
  import { v4 as uuidv4 } from 'uuid'
  // The legacy build brings its own Map.prototype.getOrInsertComputed, which the
  // default one expects from the browser (Chrome 145 and later).
  import pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
  import { _$_wysiwygEditorsList } from '../../stores/editor.store'
  import MissingFilePlaceholder from './MissingFilePlaceholder.svelte'
  import { nodeApi } from '../../utils/shims/node'
  import { toLocalPath } from '../../utils/assetUrl'

  const loadPdfjs = async (): Promise<typeof import('pdfjs-dist/legacy/build/pdf.mjs')> => {
    const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs')
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker
    return pdfjsLib
  }

  interface Props {
    __src?: string
    __maxPageHeight?: number
    __maxPageWidth?: number
    __wysiwygEditorIdToUpdate?: string | null
  }

  let {
    __src = '',
    __maxPageHeight = 800,
    __maxPageWidth = 700,
    __wysiwygEditorIdToUpdate = null
  }: Props = $props()

  // --- State ---
  let container = $state<HTMLDivElement | null>(null)
  let _exists = $state<boolean | 'checking'>('checking')
  let _rendering = $state(false)
  let _failed = $state(false)
  let _reloadToken = $state(0)

  let _loadingTask: import('pdfjs-dist').PDFDocumentLoadingTask | null = null
  // Changes with each render: one that is no longer the latest stops there.
  let _renderId = 0
  const _watchCallerId = `pdf-renderer-${uuidv4()}`

  // --- Utilities ---
  const isExternalUrl = (val: string) => /^(blob:|data:|https?:)/i.test(val || '')

  // A plain path is used as it is: a file name may contain a "%".
  const _normalizedSrc = $derived(toLocalPath(__src).split('?')[0])

  // --- Core Methods ---
  const clearRender = () => {
    _renderId += 1
    _rendering = false
    if (container) container.innerHTML = ''
    void _loadingTask?.destroy()
    _loadingTask = null
  }

  // The web reads through readAssetBlob, because its readFile answers text to a
  // guest. The desktop has no readAssetBlob: its readFile answers bytes.
  const readPdf = async (path: string): Promise<ArrayBuffer | Uint8Array> => {
    if (!nodeApi.fsPromises.readAssetBlob) return nodeApi.fsPromises.readFile(path)
    const asset = await nodeApi.fsPromises.readAssetBlob(path)
    URL.revokeObjectURL(asset.url)
    return asset.blob.arrayBuffer()
  }

  const renderPdf = async (path: string) => {
    if (!path || !container) return
    clearRender()
    const renderId = _renderId
    _rendering = true
    _failed = false

    try {
      const data = await readPdf(path)
      const pdfjsLib = await loadPdfjs()
      if (renderId !== _renderId) return
      _loadingTask = pdfjsLib.getDocument({ data })
      const pdfDoc = await _loadingTask.promise

      for (let i = 1; i <= pdfDoc.numPages; i++) {
        const page = await pdfDoc.getPage(i)
        const unscaled = page.getViewport({ scale: 1 })
        const scale = Math.min(__maxPageWidth / unscaled.width, __maxPageHeight / unscaled.height)
        const viewport = page.getViewport({ scale })

        const canvas = document.createElement('canvas')
        canvas.className = 'pdf-page-canvas'
        canvas.width = viewport.width
        canvas.height = viewport.height

        const ctx = canvas.getContext('2d')
        if (ctx) await page.render({ canvas, canvasContext: ctx, viewport }).promise
        if (renderId !== _renderId) return
        container.appendChild(canvas)
      }
    } catch (err) {
      // Releasing the document makes the render it interrupts fail.
      if (renderId !== _renderId) return
      console.error('[dynadoc] PDF Render Error:', err)
      _failed = true
    } finally {
      if (renderId === _renderId) {
        _rendering = false
        if (__wysiwygEditorIdToUpdate) {
          _$_wysiwygEditorsList.getItem(__wysiwygEditorIdToUpdate)?.commands.updatePagination()
        }
      }
    }
  }

  // --- Effects ---
  // 1. Unified Existence Check
  $effect(() => {
    const path = _normalizedSrc
    if (!path) {
      _exists = false
      return
    }
    if (isExternalUrl(path)) {
      _exists = true
      return
    }

    _exists = 'checking'
    nodeApi.fsPromises
      .exists(path)
      .then((ok) => {
        _exists = ok
      })
      .catch(() => {
        _exists = false
      })
  })

  // 2. Render
  $effect(() => {
    const path = _normalizedSrc
    void _reloadToken // Track reload requests

    if (_exists === true && path) {
      renderPdf(path)
    } else {
      clearRender()
    }
  })

  // 3. File watcher. Apart from the render, so that a reload keeps it: the
  // desktop drops a watch asked for again while the previous one is closing.
  $effect(() => {
    const path = _normalizedSrc
    if (_exists !== true || !path || isExternalUrl(path)) return undefined
    window?.api?.watchFile?.(path, _watchCallerId)
    return () => window?.api?.unwatchFile?.(path, _watchCallerId)
  })

  onMount(() => {
    const unsub = window?.api?.onFileChange?.((_: any, cid: string) => {
      if (cid === _watchCallerId) _reloadToken++
    })
    return () => {
      unsub?.()
      clearRender()
    }
  })
</script>

<div class="pdf-wrapper relative w-full h-full overflow-auto">
  {#if _exists === 'checking' || _rendering}
    <div class="absolute inset-0 flex flex-col items-center justify-center bg-base-100/90 z-10">
      <vscode-progress-ring></vscode-progress-ring>
      <span class="mt-4 text-xs font-bold uppercase tracking-widest opacity-50">
        {$_('Processing PDF')}
      </span>
    </div>
  {/if}

  {#if _exists === false || _failed}
    <MissingFilePlaceholder
      __title={$_('Document unreachable')}
      __subtitle={$_('The PDF could not be found or loaded.')}
      __path={_normalizedSrc}
    />
  {/if}

  <div
    bind:this={container}
    class="pdf-preview-container flex flex-col items-center gap-6 p-8"
    class:opacity-0={_exists !== true || _failed}
  ></div>
</div>

<style>
  .pdf-preview-container :global(.pdf-page-canvas) {
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.4);
    background: white;
    border-radius: 2px;
    max-width: 100%;
    height: auto !important;
    transition: transform 0.2s ease;
  }

  .pdf-wrapper {
    scrollbar-width: thin;
    scrollbar-color: rgba(255, 255, 255, 0.1) transparent;
  }

  :global(.pdf-preview-container canvas) {
    @apply: m-auto border border-ligt dark:border-dark rounded-[5px];
  }
  canvas {
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    transition: opacity 0.3s ease;
  }
</style>
