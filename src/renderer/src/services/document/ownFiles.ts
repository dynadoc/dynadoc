import { nodeApi } from '../../utils/shims/node'
import { isTranslationText, maybeTranslation } from './documentFiles'

/** The names in a folder without the files of the user that are named like a translation. */
export async function withoutLookalikes(folder: string, names: string[]): Promise<string[]> {
  const isOwn = await Promise.all(
    names.map(async (name) => {
      if (!maybeTranslation(name, names) || /^index\./i.test(name)) return true
      const path = nodeApi.path.join(folder, name)
      const text = await nodeApi.fsPromises.readFile(path, 'utf-8').catch(() => '')
      return isTranslationText(String(text ?? ''))
    })
  )
  return names.filter((_, index) => isOwn[index])
}
