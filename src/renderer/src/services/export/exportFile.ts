import Platform from '../../libs/platform'
import { nodeApi } from '../../utils/shims/node'

type SaveDialog = {
  title?: string
  defaultPath?: string
  filters?: { name: string; extensions: string[] }[]
}

/**
 * Where a made file goes: the place chosen on a computer. A browser and a
 * phone have no such place, there it is only the name of the download.
 */
export async function askWhereToExport(options: SaveDialog): Promise<string | null> {
  if (Platform.isDesktopPlatform) return (await window.api.saveDialogFile(options)) || null
  return nodeApi.path.basename(options.defaultPath || '') || 'export'
}

/** Writes the file there, or hands it to the person as a download. */
export async function writeExport(place: string, data: string | Uint8Array): Promise<void> {
  if (Platform.isDesktopPlatform) {
    // Written as chosen: the save dialog grants that file, not its folder.
    await nodeApi.fsPromises.writeFile(place, data as never)
    return
  }
  const link = document.createElement('a')
  // No type: with one, a browser adds an extension of its own to some names.
  link.href = URL.createObjectURL(new Blob([data as BlobPart]))
  link.download = nodeApi.path.basename(place)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}
