/** Whether the words that may be misspelled are underlined, in every document. */
import { get, writable } from 'svelte/store'

const KEY = 'ui:spelling'

const stored = (): boolean => {
  try {
    return localStorage.getItem(KEY) === 'on'
  } catch {
    return false
  }
}

/** The desktop app has its own checker; a browser always has it ready. */
const setChecker = (isOn: boolean): void => {
  const { api } = globalThis as unknown as {
    api?: { setSpellChecker?: (isOn: boolean) => Promise<void> }
  }
  void api?.setSpellChecker?.(isOn)?.catch(() => {})
}

export const _$_isSpelling = writable(stored())
if (get(_$_isSpelling)) setChecker(true)

export function setSpelling(isOn = !get(_$_isSpelling)): boolean {
  _$_isSpelling.set(isOn)
  setChecker(isOn)
  try {
    localStorage.setItem(KEY, isOn ? 'on' : 'off')
  } catch {
    // Without storage, it holds until the window is closed.
  }
  return isOn
}
