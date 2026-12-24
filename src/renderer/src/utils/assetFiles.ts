import { directoryEntryName } from './uniqueName'

/**
 * The full paths of the files in an asset folder, from what `readdir` answered
 * for it. Node answers names; on the web the drive answers entry objects, which
 * joined as "[object Object]" (#165).
 */
export function assetFilePaths(
  dir: string,
  entries: unknown[],
  join: (...parts: string[]) => string
): string[] {
  return entries.map((entry) => join(dir, directoryEntryName(entry)))
}
