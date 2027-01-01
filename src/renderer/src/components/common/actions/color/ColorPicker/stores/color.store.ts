import { persisted } from 'svelte-persisted-store'

export type ColorMode = 'text' | 'highlight' | 'background'

export interface AppColorState {
  /** The last color given by each button of the ribbon. */
  selection: Record<ColorMode, string>
  /** Colors picked lately, the last one first. */
  history: string[]
}

export const NO_COLOR = 'transparent'
const RECENT = 10

/** What a button gives before a color was picked with it. */
const FIRST_COLORS: Record<ColorMode, string> = {
  text: '#FF0000',
  highlight: '#FFFF00',
  background: '#D9D9D9'
}

export const colorStore = persisted<AppColorState>('app_color_manager', {
  selection: { text: '', highlight: '', background: '' },
  history: []
})

export function lastColor(state: AppColorState, mode: ColorMode): string {
  const color = state.selection?.[mode]
  return color && color !== NO_COLOR ? color : FIRST_COLORS[mode]
}

export const colorActions = {
  /** Remembers a picked color, and gives it to the button of `mode`. */
  setColor: (mode: ColorMode | undefined, color: string): void => {
    if (color === NO_COLOR) return
    colorStore.update((state) => ({
      ...state,
      selection: mode ? { ...state.selection, [mode]: color } : state.selection,
      history: [color, ...(state.history ?? []).filter((other) => other !== color)].slice(0, RECENT)
    }))
  }
}
