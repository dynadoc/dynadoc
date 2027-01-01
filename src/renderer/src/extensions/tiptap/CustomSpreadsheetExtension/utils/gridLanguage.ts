/**
 * The `lang` of every fortune-sheet grid.
 *
 * Without one the grid takes the browser's language for its menus, but its
 * status bar then writes numbers the Chinese way: 1234567 showed as
 * "123万4567.00". This is the language the grid would pick by itself.
 */
export const GRID_LANGUAGE: string =
  typeof navigator === 'undefined' ? 'en' : navigator.languages?.[0] || navigator.language || 'en'
