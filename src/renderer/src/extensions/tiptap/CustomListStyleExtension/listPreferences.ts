/** What the user chose about lists, kept between two sessions. */
import { writable, type Writable } from 'svelte/store'
import { readLevels, type ListLevels } from './listLevels'

function stored<T>(key: string, fallback: T, read: (value: unknown) => T): Writable<T> {
  let first = fallback
  try {
    const text = localStorage.getItem(key)
    if (text !== null) first = read(JSON.parse(text))
  } catch {
    // Without a storage, or with a value nobody can read, the default is used.
  }
  const store = writable(first)
  let isFirst = true
  store.subscribe((value) => {
    if (isFirst) return
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // The choice then lasts until the application is closed.
    }
  })
  isFirst = false
  return store
}

/** "1." typed at the start of a line makes a list. */
export const autoNumbering = stored('dynadoc.lists.auto', true, (value) => value !== false)

export interface CustomList {
  kind: 'orderedList' | 'bulletList'
  levels: ListLevels
}

const MAX_CUSTOM = 12

/** The lists made with "Customize…", the last one first. */
export const customLists = stored<CustomList[]>('dynadoc.lists.custom', [], (value) =>
  (Array.isArray(value) ? value : []).slice(0, MAX_CUSTOM).flatMap((entry) => {
    const levels = readLevels(JSON.stringify(entry?.levels ?? null))
    const kind = entry?.kind === 'bulletList' ? 'bulletList' : 'orderedList'
    return levels ? [{ kind, levels } as CustomList] : []
  })
)

export function keepCustomList(list: CustomList): void {
  const text = JSON.stringify(list)
  customLists.update((lists) =>
    [list, ...lists.filter((entry) => JSON.stringify(entry) !== text)].slice(0, MAX_CUSTOM)
  )
}
