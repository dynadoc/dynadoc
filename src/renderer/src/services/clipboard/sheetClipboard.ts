/**
 * Cut, copy and paste in a sheet. The grid has no command for them, only keys
 * and the paste of the page, so a button presses its keys.
 */
import { pasteEventOf, type ClipboardContent, type PasteMode } from './clipboardData'

/** The grid in front, where the keys go. */
function gridInFront(): HTMLElement | null {
  const grids = [...document.querySelectorAll<HTMLElement>('.fortune-sheet-overlay')]
  return grids.find((grid) => grid.getClientRects().length > 0) ?? null
}

/**
 * The grid copies through a hidden text, which it puts into itself. Inside of a
 * document, the document then copies in its place: the whole sheet and not the
 * cells. The grid takes the text that is there, so there is one outside of it.
 */
export function keepCopyOutside(): void {
  const id = 'fortune-copy-content'
  if (document.getElementById(id)) return
  const text = document.createElement('div')
  text.id = id
  text.contentEditable = 'true'
  text.setAttribute('aria-hidden', 'true')
  text.tabIndex = -1
  Object.assign(text.style, { position: 'fixed', left: '-10000px', width: '0', height: '0' })
  document.body.append(text)
}

/** The cell that is being written in, which is a text of its own. */
const isWriting = (): boolean =>
  !!document.activeElement?.closest('.luckysheet-input-box-inner, .fortune-fx-input') &&
  !!document.activeElement.textContent

function pressKey(grid: HTMLElement, code: 'KeyC' | 'KeyX' | 'KeyV'): void {
  const key = code.slice(-1).toLowerCase()
  grid.dispatchEvent(
    new KeyboardEvent('keydown', { code, key, ctrlKey: true, bubbles: true, cancelable: true })
  )
}

export function copyCells(isCut = false): boolean {
  if (isWriting()) return document.execCommand(isCut ? 'cut' : 'copy')
  const grid = gridInFront()
  if (!grid) return false
  grid.focus({ preventScroll: true })
  pressKey(grid, isCut ? 'KeyX' : 'KeyC')
  return true
}

export function pasteCells(content: ClipboardContent, mode: PasteMode = 'source'): boolean {
  if (isWriting()) return document.execCommand('insertText', false, content.text ?? '')
  const grid = gridInFront()
  if (!grid || (!content.html && !content.text)) return false
  grid.focus({ preventScroll: true })
  pressKey(grid, 'KeyV')
  const given = mode === 'source' ? content : { text: content.text }
  grid.dispatchEvent(pasteEventOf(given))
  return true
}
