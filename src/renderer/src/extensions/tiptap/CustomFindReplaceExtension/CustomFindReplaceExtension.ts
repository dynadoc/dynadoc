import { Extension, isMacOS, type CommandProps, type Editor } from '@tiptap/core'
import { Plugin, PluginKey, TextSelection, NodeSelection } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'
import { _$_findBar, openReplaceBar } from './findBar.store'
import {
  findMatches,
  replaceAllMatches,
  replaceMatch,
  type FindOptions,
  type Match
} from './findMatches'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    findReplace: {
      /** Replaces the current match of the find bar, then moves to the next one. */
      replaceCurrentMatch: (replacement: string) => ReturnType
      /** Replaces every match of `query` in the document, as one undo step. */
      replaceMatches: (query: string, replacement: string, options?: FindOptions) => ReturnType
    }
  }
}

const findKey = new PluginKey<FindPluginState>('findReplace')
const META = 'findReplace'

interface FindPluginState {
  query: string
  caseSensitive: boolean
  wholeWord: boolean
  ignoreAccents: boolean
  currentIdx: number
  matches: Match[]
  decorations: DecorationSet
  reveals: number // changes each time the bar moves to a match
}

export interface FindReplaceOptions {
  /** Whether the replace row exists for the active document. */
  replaceAvailable: () => boolean
}

function matchSelection(doc: PMNode, match: Match): TextSelection | NodeSelection {
  return match.isAtom
    ? NodeSelection.create(doc, match.from)
    : TextSelection.create(doc, match.from, match.to)
}

/**
 * In Suggesting mode only typed and pasted text becomes a suggestion: a
 * replace would change the document behind the review, so it is refused.
 */
function canReplace(editor: Editor): boolean {
  const review = (editor.storage as { review?: { enabled?: boolean } }).review
  return editor.isEditable && !review?.enabled
}

function buildDecorations(doc: any, matches: Match[], currentIdx: number): DecorationSet {
  const decos = matches.map((m, i) => {
    const isCurrent = i === currentIdx
    if (m.isAtom) {
      return Decoration.node(m.from, m.to, {
        class: isCurrent ? 'find-match-block find-match-block--current' : 'find-match-block'
      })
    }
    return Decoration.inline(m.from, m.to, {
      class: isCurrent ? 'find-match find-match--current' : 'find-match'
    })
  })
  return DecorationSet.create(doc, decos)
}

/**
 * Brings the current match into view. ProseMirror's own scrollIntoView() does
 * nothing while the browser selection is outside the editor, which is the
 * normal case here: the keyboard is in the find bar.
 */
function revealCurrentMatch(view: EditorView): void {
  view.dom
    .querySelector('.find-match--current, .find-match-block--current')
    ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

export const CustomFindReplaceExtension = Extension.create<FindReplaceOptions>({
  name: 'findReplace',

  addOptions() {
    return { replaceAvailable: () => true }
  },

  addKeyboardShortcuts() {
    return {
      'Mod-f': () => {
        _$_findBar.update((s) => ({ ...s, open: true }))
        return true
      },
      // Cmd+H hides the app on macOS.
      [isMacOS() ? 'Mod-Alt-f' : 'Mod-h']: () => {
        if (!this.options.replaceAvailable()) return false
        openReplaceBar()
        return true
      }
    }
  },

  addCommands() {
    return {
      setFindQuery:
        (
          query: string,
          opts: { caseSensitive?: boolean; wholeWord?: boolean; ignoreAccents?: boolean } = {}
        ) =>
        ({ state, dispatch }: any) => {
          if (dispatch)
            dispatch(
              state.tr.setMeta(META, {
                query,
                caseSensitive: opts.caseSensitive ?? false,
                wholeWord: opts.wholeWord ?? false,
                ignoreAccents: opts.ignoreAccents ?? false,
                currentIdx: 0
              })
            )
          return true
        },

      findNext:
        () =>
        ({ state, dispatch }: any) => {
          const ps: FindPluginState = findKey.getState(state)
          if (!ps || ps.matches.length === 0) return false
          const nextIdx = (ps.currentIdx + 1) % ps.matches.length
          if (dispatch) {
            const match = ps.matches[nextIdx]
            const sel = matchSelection(state.doc, match)
            dispatch(state.tr.setMeta(META, { currentIdx: nextIdx }).setSelection(sel))
          }
          return true
        },

      findPrev:
        () =>
        ({ state, dispatch }: any) => {
          const ps: FindPluginState = findKey.getState(state)
          if (!ps || ps.matches.length === 0) return false
          const prevIdx = (ps.currentIdx - 1 + ps.matches.length) % ps.matches.length
          if (dispatch) {
            const match = ps.matches[prevIdx]
            const sel = matchSelection(state.doc, match)
            dispatch(state.tr.setMeta(META, { currentIdx: prevIdx }).setSelection(sel))
          }
          return true
        },

      replaceCurrentMatch:
        (replacement: string) =>
        ({ editor, state, tr, dispatch }: CommandProps) => {
          const ps = findKey.getState(state)
          const match = ps?.matches[ps.currentIdx]
          if (!ps || !match || !canReplace(editor)) return false
          if (dispatch) {
            let resumeAt = match.to
            // A match that cannot be replaced is only stepped over.
            if (!match.locked) {
              replaceMatch(tr, match, replacement)
              resumeAt = match.from + replacement.length
            }
            const matches = findMatches(tr.doc, ps.query, ps)
            const nextIdx = Math.max(
              0,
              matches.findIndex((m) => m.from >= resumeAt)
            )
            tr.setMeta(META, { currentIdx: nextIdx })
            if (matches[nextIdx]) tr.setSelection(matchSelection(tr.doc, matches[nextIdx]))
          }
          return true
        },

      replaceMatches:
        (query: string, replacement: string, options: FindOptions = {}) =>
        ({ editor, tr, dispatch }: CommandProps) => {
          if (!canReplace(editor)) return false
          if (!dispatch) return findMatches(tr.doc, query, options).some((m) => !m.locked)
          return replaceAllMatches(tr, query, replacement, options) > 0
        },

      clearFind:
        () =>
        ({ state, dispatch }: any) => {
          if (dispatch) dispatch(state.tr.setMeta(META, { query: '', currentIdx: 0 }))
          return true
        }
    } as any
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<FindPluginState>({
        key: findKey,
        state: {
          init(_config, state): FindPluginState {
            return {
              query: '',
              caseSensitive: false,
              wholeWord: false,
              ignoreAccents: false,
              currentIdx: 0,
              matches: [],
              decorations: DecorationSet.empty,
              reveals: 0
            }
          },
          apply(tr, prev, _old, newState): FindPluginState {
            const meta = tr.getMeta(META)

            let { query, caseSensitive, wholeWord, ignoreAccents, currentIdx } = prev

            if (meta) {
              if (meta.query !== undefined) query = meta.query
              if (meta.caseSensitive !== undefined) caseSensitive = meta.caseSensitive
              if (meta.wholeWord !== undefined) wholeWord = meta.wholeWord
              if (meta.ignoreAccents !== undefined) ignoreAccents = meta.ignoreAccents
              if (meta.currentIdx !== undefined) currentIdx = meta.currentIdx
            }

            const needsRebuild = !!(meta || tr.docChanged)
            const matches = needsRebuild
              ? findMatches(newState.doc, query, { caseSensitive, wholeWord, ignoreAccents })
              : prev.matches

            if (currentIdx >= matches.length) currentIdx = 0

            const decorations = needsRebuild
              ? buildDecorations(newState.doc, matches, currentIdx)
              : currentIdx !== prev.currentIdx
                ? buildDecorations(newState.doc, matches, currentIdx)
                : prev.decorations.map(tr.mapping, newState.doc)

            // Sync counts back to the Svelte store
            const total = matches.length
            const locked = matches.filter((m) => m.locked).length
            queueMicrotask(() => {
              _$_findBar.update((s) =>
                s.totalCount !== total || s.lockedCount !== locked || s.currentIdx !== currentIdx
                  ? { ...s, totalCount: total, lockedCount: locked, currentIdx }
                  : s
              )
            })

            const reveals = meta ? prev.reveals + 1 : prev.reveals
            return {
              query,
              caseSensitive,
              wholeWord,
              ignoreAccents,
              currentIdx,
              matches,
              decorations,
              reveals
            }
          }
        },
        view: () => ({
          update(view, prevState) {
            if (findKey.getState(view.state)?.reveals === findKey.getState(prevState)?.reveals)
              return
            // Once the update is over: ProseMirror may restore the scroll position in it.
            queueMicrotask(() => {
              if (!view.isDestroyed) revealCurrentMatch(view)
            })
          }
        }),
        props: {
          decorations(state) {
            return findKey.getState(state)?.decorations ?? DecorationSet.empty
          }
        }
      })
    ]
  }
})
