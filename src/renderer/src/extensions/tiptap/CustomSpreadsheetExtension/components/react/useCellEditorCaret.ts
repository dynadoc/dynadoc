import { useEffect, type MutableRefObject } from 'react'

/**
 * Puts the caret at the end of the cell editor as soon as a cell is edited.
 *
 * F2, Enter and a double-click open the editor on the cell's value. fortune-sheet
 * 1.0.4 (InputBox) writes that value, which leaves the caret before it, and only
 * moves the caret to the end in a `setTimeout`. Keys that arrive in between, as
 * they do when the page is busy, were typed before the value: `3` then `10` gave
 * `103` (dynadoc#68). After a double-click they were lost, because the editor
 * does not have the focus until that same timeout.
 *
 * A MutationObserver runs before the browser handles the next key. It watches
 * the container, as the Workbook adds its input box after its first render and
 * can be mounted again. Call this hook after the ones that rewrite the editor on
 * that same change: observers run in creation order.
 */
export function useCellEditorCaret(
  containerRef: MutableRefObject<HTMLElement | null>,
  enabled: boolean
): void {
  useEffect(() => {
    const root = containerRef.current
    if (!enabled || !root) return undefined

    // The input box while a cell is edited: fortune-sheet raises it then.
    let editing: HTMLElement | null = null
    const observer = new MutationObserver((records) => {
      const box = records
        .map((record) => record.target as HTMLElement)
        .find((target) => target.classList.contains('luckysheet-input-box'))
      if (!box) return
      const wasEditing = editing === box
      editing = box.style.zIndex === '19' ? box : null
      if (!editing || wasEditing) return
      // Editing in the formula bar keeps the focus there.
      if (document.activeElement?.id === 'luckysheet-functionbox-cell') return
      const cellInput = box.querySelector<HTMLElement>('#luckysheet-rich-text-editor')
      if (!cellInput) return
      cellInput.focus()
      const selection = window.getSelection()
      selection?.selectAllChildren(cellInput)
      selection?.collapseToEnd()
    })
    observer.observe(root, { subtree: true, attributes: true, attributeFilter: ['style'] })
    return () => observer.disconnect()
  }, [containerRef, enabled])
}
