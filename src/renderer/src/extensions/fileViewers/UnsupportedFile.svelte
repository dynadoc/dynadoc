<!-- A file the app has no viewer for: it can still be opened elsewhere. -->
<script lang="ts">
  import { _ } from 'svelte-i18n'
  import toast from 'svelte-hot-french-toast'
  import Platform from '../../libs/platform'
  import { nodeApi } from '../../utils/shims/node'

  let { path }: { path: string } = $props()

  const isDesktop = Platform.getPlatform() === Platform.SUPPORTED_PLATFORMS.desktop
  const _name = $derived(nodeApi.path.basename(path))

  async function open(): Promise<void> {
    try {
      if (isDesktop) return void (await window.api.openFile(path))
      const bytes = (await nodeApi.fsPromises.readFile(path)) as BlobPart
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([bytes]))
      link.download = _name
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
    } catch (error) {
      console.error('The file could not be opened', error)
      toast.error($_('This file could not be opened.'))
    }
  }
</script>

<div class="unsupported">
  <i class="ph-light ph-file"></i>
  <h3>{_name}</h3>
  <p>{$_('This type of file cannot be shown here. It stays in the document.')}</p>
  <button type="button" onclick={open}>
    {isDesktop ? $_('Open with another app') : $_('Download')}
  </button>
</div>

<style>
  .unsupported {
    display: flex;
    flex-direction: column;
    gap: 6px;
    align-items: center;
    justify-content: center;
    height: 100%;
    padding: 24px;
    color: var(--color-base-content);
    text-align: center;
  }
  i {
    font-size: 44px;
    opacity: 0.5;
  }
  h3 {
    margin: 4px 0 0;
    font-size: 15px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  p {
    margin: 0 0 10px;
    font-size: 13px;
    opacity: 0.7;
  }
  button {
    min-height: 36px;
    padding: 0 16px;
    border: 0;
    border-radius: 7px;
    background: var(--accent);
    color: var(--accent-on);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }
</style>
