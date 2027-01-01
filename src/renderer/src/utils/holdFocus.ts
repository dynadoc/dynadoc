/**
 * For a dialog: takes the keyboard from the page behind, keeps Tab inside, and
 * gives the focus back at the end. The focus goes to `[data-focus-first]`.
 */
export function holdFocus(dialog: HTMLElement): { destroy: () => void } {
  const before = document.activeElement as HTMLElement | null
  const buttons = (): HTMLElement[] =>
    Array.from(
      dialog.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]'
      )
    )
  const first = dialog.querySelector<HTMLElement>('[data-focus-first]') ?? buttons()[0]
  first?.focus({ preventScroll: true })

  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Tab') return
    const all = buttons()
    const at = all.indexOf(document.activeElement as HTMLElement)
    const next = (at + (event.shiftKey ? -1 : 1) + all.length) % all.length
    event.preventDefault()
    all[next]?.focus()
  }
  dialog.addEventListener('keydown', onKey)
  return {
    destroy: () => {
      dialog.removeEventListener('keydown', onKey)
      if (before?.isConnected) before.focus({ preventScroll: true })
    }
  }
}
