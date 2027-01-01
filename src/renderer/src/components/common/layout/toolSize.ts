import { getContext, setContext } from 'svelte'

/**
 * How a tool is drawn, decided by the group it is in and not by each tool:
 * - `large`: as high as the ribbon, its name under the icon;
 * - `row`: one of the tools above each other, its name beside the icon;
 * - `small`: one of the tools in a line, only its icon.
 */
export type ToolSize = 'large' | 'row' | 'small'

const KEY = 'tool-size'

export const setToolSize = (size: ToolSize): void => void setContext(KEY, size)
export const toolSize = (): ToolSize => getContext<ToolSize>(KEY) ?? 'large'

/** A name of two words that is put on two lines under its icon. */
export const isLong = (label = ''): boolean =>
  label.length > 13 && label.trim().split(' ').length === 2
