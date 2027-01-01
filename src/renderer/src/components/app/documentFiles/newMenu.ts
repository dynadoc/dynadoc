import { get } from 'svelte/store'
import { _ } from 'svelte-i18n'
import {
  activeRoot,
  addFiles,
  askNewFile,
  openChild,
  showFiles
} from '../../../services/document/documentFileMenu'
import { goToNewDocumentScreen } from '../../../utils/common.utils'
import type { PopMenuItem } from './PopMenu.svelte'

/** What the + button offers: a file of the open document first, then another document. */
export function newMenuItems(): PopMenuItem[] {
  const t = get(_)
  const another: PopMenuItem = {
    icon: 'ph-file-plus',
    label: t('New document'),
    run: goToNewDocumentScreen
  }
  if (!activeRoot()) return [another]
  return [
    { icon: 'ph-note-blank', label: t('New file in this document…'), run: () => askNewFile() },
    {
      icon: 'ph-folder-plus',
      label: t('New folder in this document…'),
      run: () => askNewFile(undefined, 'folder')
    },
    {
      icon: 'ph-upload-simple',
      label: t('Add files from this device…'),
      run: async () => {
        const added = await addFiles()
        if (added.length === 1) await openChild(added[0])
      }
    },
    { icon: 'ph-tree-structure', label: t('Files of this document…'), run: showFiles },
    { ...another, isFirst: true }
  ]
}
