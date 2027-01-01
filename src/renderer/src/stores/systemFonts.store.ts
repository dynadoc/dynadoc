import { writable } from 'svelte/store'

/**
 * The fonts of this computer, asked for once and shared by every font picker.
 *
 * Asking takes the system a moment, so the names found last time are shown
 * until the answer comes: the list is there at the first click.
 */
const CACHE_KEY = 'ddoc.fonts'

function readCache(): string[] {
  try {
    const names = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '[]')
    return Array.isArray(names) ? names.filter((name) => typeof name === 'string') : []
  } catch {
    return []
  }
}

const fonts = writable<string[]>(readCache())
const ready = writable(false)
let loading: Promise<void> | null = null

export function loadSystemFonts(): Promise<void> {
  loading ??= (async () => {
    try {
      const found = ((await window.api?.getFonts()) ?? []) as (string | { name?: string })[]
      const names = found.map((font) => (typeof font === 'string' ? font : (font?.name ?? '')))
      const next = [...new Set(names.map((name) => name.replace(/^['"]|['"]$/g, '')))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b))
      if (next.length > 0) {
        fonts.set(next)
        localStorage.setItem(CACHE_KEY, JSON.stringify(next))
      }
    } catch (error) {
      console.warn('Could not list the fonts', error)
      loading = null
    } finally {
      ready.set(true)
    }
  })()
  return loading
}

export const systemFonts = { subscribe: fonts.subscribe }
export const areFontsListed = { subscribe: ready.subscribe }
