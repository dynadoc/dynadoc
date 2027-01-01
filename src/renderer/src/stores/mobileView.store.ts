import { derived, get, writable, type Readable } from 'svelte/store'
import {
  _$_activePrimarySidebarItem,
  _$_activeSecondarySidebarItem,
  _$_leftSidebarVisible,
  _$_primarySidebarVisible,
  _$_rightSidebarVisible,
  _$_secondarySidebarVisible
} from './common.store'
import { createUiPersistedStore } from './uiPersistence'
import { viewport } from './viewport.store'

/**
 * How a phone shows a text: its lines as long as the screen is wide, or its pages.
 * It is a choice of the reader. The document keeps its own setting.
 */
export const _$_phoneView = createUiPersistedStore<'lines' | 'pages'>('ui:phoneView', 'lines')

/** The ribbon of a phone is open, in the place of the keyboard. */
export const _$_phoneToolsOpen = writable(false)

const sides = {
  left: [_$_leftSidebarVisible, _$_primarySidebarVisible],
  right: [_$_rightSidebarVisible, _$_secondarySidebarVisible]
}
type Side = keyof typeof sides

const isOpen = (side: Side): Readable<boolean> =>
  derived(sides[side], (shown) => shown.some(Boolean))
export const _$_openDrawer = derived(
  [viewport, isOpen('left'), isOpen('right')],
  ([$viewport, $left, $right]): Side | null =>
    !$viewport.hasDrawers ? null : $right ? 'right' : $left ? 'left' : null
)

const setDrawer = (side: Side, open: boolean): void => {
  sides[side].forEach((store) => {
    if (get(store) !== open) store.set(open)
  })
  // A panel that was closed by its own icon has nothing to show the next time, and an
  // empty choice can come back from the settings as an empty list.
  if (!open) return
  if (side === 'left')
    _$_activePrimarySidebarItem.update((item) => (item?.length ? item : 'navigation'))
  else _$_activeSecondarySidebarItem.update((item) => (item?.length ? item : 'review'))
}

export function closeDrawers(): void {
  setDrawer('left', false)
  setDrawer('right', false)
}

export function toggleDrawer(side: Side): void {
  const open = get(_$_openDrawer) !== side
  closeDrawers()
  setDrawer(side, open)
}

/**
 * Keeps one drawer at a time, whole. The rest of the app opens a panel by its own
 * store, as beside a document on a desktop.
 */
export function keepOneDrawer(): () => void {
  let isBusy = false
  const watch = (side: Side, other: Side): (() => void) => {
    let wasWhole = false
    return derived(sides[side], (shown) => shown).subscribe((shown) => {
      const isWhole = shown.every(Boolean)
      if (!isBusy && shown.some(Boolean) && get(viewport).hasDrawers) {
        isBusy = true
        if (wasWhole && !isWhole) {
          setDrawer(side, false)
        } else {
          setDrawer(other, false)
          setDrawer(side, true)
        }
        isBusy = false
      }
      wasWhole = sides[side].every((store) => get(store))
    })
  }
  let hadDrawers = false
  const stops = [
    viewport.subscribe(({ hasDrawers }) => {
      if (hasDrawers && !hadDrawers) closeDrawers()
      hadDrawers = hasDrawers
    }),
    watch('left', 'right'),
    watch('right', 'left')
  ]
  return () => stops.forEach((stop) => stop())
}
