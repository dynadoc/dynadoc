import { functionHTMLGenerate } from '@fortune-sheet/core'

/**
 * Shows the input a cell keeps aside instead of the formula fortune-sheet
 * computes: in the formula bar when the cell is selected, and in the cell
 * editor and the bar when it is edited. Used for `@variables` and for the
 * defined names of an imported .xlsx.
 *
 * `selectedSource` gives that input for the selected cell, or null to leave
 * what fortune-sheet shows. fortune-sheet draws nothing on its first render,
 * and draws everything anew when the sheet shown goes away (undoing the + tab),
 * so this follows its inputs. `onInputs` gets the cell editor and the bar each
 * time they are new. Returns the function that stops it.
 */
export function showCellSource(
  root: HTMLElement | null | undefined,
  selectedSource: () => string | null,
  onInputs?: (cellInput: HTMLElement, fxInput: HTMLElement) => void
): () => void {
  if (!root) return () => {}
  let attached: Attached | null = null
  const follow = (): void => {
    if (attached?.inputs.every((input) => input.isConnected)) return
    attached?.stop()
    attached = attach(root, selectedSource, onInputs)
  }
  follow()
  const rootObserver = new MutationObserver(follow)
  rootObserver.observe(root, { childList: true, subtree: true })
  return () => {
    rootObserver.disconnect()
    attached?.stop()
  }
}

/**
 * Writes `source` in an input of the grid. fortune-sheet finds the caret again
 * after each key from the spans it cuts a formula into: on plain text, the
 * second key typed lands in the middle of the formula. A formula may come from
 * a file, so its spans are used only if they hold exactly its text (no part of
 * it was read as markup).
 */
function writeSource(input: HTMLElement, source: string): void {
  // Already there: writing it again would lose the caret a click just placed.
  if (input.textContent === source) return
  if (source.startsWith('=')) {
    const template = document.createElement('template')
    template.innerHTML = functionHTMLGenerate(source)
    if (template.content.textContent === source) {
      input.replaceChildren(template.content)
      return
    }
  }
  input.textContent = source
}

type Attached = { inputs: HTMLElement[]; stop: () => void }

/** Null when fortune-sheet has not drawn its inputs yet. */
function attach(
  root: HTMLElement,
  selectedSource: () => string | null,
  onInputs?: (cellInput: HTMLElement, fxInput: HTMLElement) => void
): Attached | null {
  const cellInput = root.querySelector<HTMLElement>('#luckysheet-rich-text-editor')
  const fxInput = root.querySelector<HTMLElement>('#luckysheet-functionbox-cell')
  const inputBox = root.querySelector<HTMLElement>('.luckysheet-input-box')
  if (!cellInput || !fxInput || !inputBox) return null
  onInputs?.(cellInput, fxInput)

  let editing = false
  const boxObserver = new MutationObserver(() => {
    const nowEditing = inputBox.style.zIndex === '19'
    if (nowEditing && !editing) {
      const source = selectedSource()
      // Empty when typing over the cell: then the typed text wins.
      if (source && cellInput.innerText.trim() !== '') {
        writeSource(cellInput, source)
        writeSource(fxInput, source)
      }
    }
    const ended = editing && !nowEditing
    editing = nowEditing
    if (ended) showInBar()
  })
  boxObserver.observe(inputBox, { attributes: true, attributeFilter: ['style'] })

  const showInBar = (): void => {
    if (editing || !fxInput.isConnected || document.activeElement === fxInput) return
    const source = selectedSource()
    if (source) writeSource(fxInput, source)
  }
  const fxObserver = new MutationObserver(showInBar)
  fxObserver.observe(fxInput, { childList: true, characterData: true, subtree: true })
  // A click on another cell writes its formula in the bar while the bar still
  // has the focus.
  const onBlur = (): void => {
    setTimeout(showInBar)
  }
  fxInput.addEventListener('blur', onBlur)
  // The bar may already show the selected cell.
  showInBar()

  return {
    inputs: [cellInput, fxInput, inputBox],
    stop: () => {
      boxObserver.disconnect()
      fxObserver.disconnect()
      fxInput.removeEventListener('blur', onBlur)
    }
  }
}
