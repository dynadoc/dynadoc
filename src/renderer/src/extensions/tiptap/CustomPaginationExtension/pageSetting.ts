/**
 * A setting of the pages that is a part of the document, though not of its text:
 * undo and redo go through it, and the editors of other people follow. It is in
 * the state of the editor, changed by a step, and in the Yjs document.
 */
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PMNode } from '@tiptap/pm/model'
import { PluginKey, type EditorState, type PluginSpec, type Transaction } from '@tiptap/pm/state'
import { Step, StepResult } from '@tiptap/pm/transform'
import type { EditorView } from '@tiptap/pm/view'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import type { Map as YMap } from 'yjs'

const MAP_NAME = 'pageSettings'
/** Changes that follow each other this fast are undone together, as in the text. */
const GROUP_DELAY = 500

const sharedMap = (editor: Editor): YMap<unknown> | null =>
  ySyncPluginKey.getState(editor.state)?.doc?.getMap(MAP_NAME) ?? null

export interface PageSetting<T> {
  get: (state: EditorState) => T
  /** `group`: what is changed. The same one again soon after is one undo step with it. */
  change: (tr: Transaction, before: T, after: T, group?: string) => Transaction
  plugin: (editor: Editor, options: PageSettingOptions<T>) => PluginSpec<T>
}

export interface PageSettingOptions<T> {
  initial: T
  onChange: (value: T) => void
  /** After every update of the editor. */
  onUpdate: (view: EditorView) => void
  onStart?: (view: EditorView) => void
  onEnd?: () => void
}

export function createPageSetting<T>(name: string, read: (value: unknown) => T): PageSetting<T> {
  const key = new PluginKey<T>(name)
  /** Marks what this editor writes in the Yjs document. */
  const own = `own-${name}`
  let last: { tr: Transaction; group: string; time: number } | null = null

  class SettingStep extends Step {
    constructor(
      readonly before: T,
      readonly after: T
    ) {
      super()
    }
    /** The text stays as it is. */
    apply(doc: PMNode): StepResult {
      return StepResult.ok(doc)
    }
    invert(): SettingStep {
      return new SettingStep(this.after, this.before)
    }
    map(): SettingStep {
      return this
    }
    toJSON(): { stepType: string; before: T; after: T } {
      return { stepType: name, before: this.before, after: this.after }
    }
    static fromJSON(_schema: unknown, json: Record<string, unknown>): SettingStep {
      return new SettingStep(read(json.before), read(json.after))
    }
  }
  Step.jsonID(name, SettingStep)

  return {
    get: (state) => key.getState(state) as T,

    change(tr, before, after, group) {
      tr.step(new SettingStep(before, after))
      const isSame = group && last?.group === group && tr.time - last.time < GROUP_DELAY
      // The history adds what is appended to the step before it.
      if (isSame && last) tr.setMeta('appendedTransaction', last.tr)
      else closeHistory(tr)
      last = group ? { tr: isSame && last ? last.tr : tr, group, time: tr.time } : null
      return tr
    },

    plugin: (editor, { initial, onChange, onUpdate, onStart, onEnd }) => ({
      key,
      state: {
        init: () => initial,
        apply: (tr, value) =>
          tr.steps.reduce((now, step) => (step instanceof SettingStep ? step.after : now), value)
      },
      view: (view) => {
        const map = sharedMap(editor)
        const pull = (_event?: unknown, transaction?: { origin: unknown }): void => {
          if (!map?.has(name) || transaction?.origin === own || view.isDestroyed) return
          const next = read(map.get(name))
          const now = key.getState(view.state) as T
          if (JSON.stringify(next) === JSON.stringify(now)) return
          const { tr } = view.state
          view.dispatch(tr.step(new SettingStep(now, next)).setMeta('addToHistory', false))
        }
        map?.observe(pull)
        // Not while the view is being made.
        queueMicrotask(pull)
        onStart?.(view)
        return {
          update: (_view, before) => {
            const value = key.getState(view.state) as T
            if (value !== key.getState(before)) {
              if (map && JSON.stringify(map.get(name)) !== JSON.stringify(value)) {
                map.doc?.transact(() => map.set(name, value), own)
              }
              onChange(value)
            }
            onUpdate(view)
          },
          destroy: () => {
            map?.unobserve(pull)
            onEnd?.()
          }
        }
      }
    })
  }
}
