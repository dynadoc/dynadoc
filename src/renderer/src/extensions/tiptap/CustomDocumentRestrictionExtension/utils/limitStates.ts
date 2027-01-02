/** Where a document is with its limits. No imports: the smoke tests run this file alone. */
export type LimitState = 'none' | 'ok' | 'near' | 'over' | 'under'

export interface Limit {
  min: number
  max: number | null
}

const numberOr = <T>(value: unknown, other: T): number | T =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : other

/** A rule as it is saved: JSON keeps "no maximum" as null. */
export function limitOf(rule: unknown): Limit {
  const { min, max } = (rule ?? {}) as { min?: unknown; max?: unknown }
  return { min: numberOr(min, 0), max: numberOr(max, null) }
}

export function stateOf({ min, max }: Limit, count: number): LimitState {
  if (!min && max === null) return 'none'
  if (max !== null && count > max) return 'over'
  if (count < min) return 'under'
  return max !== null && count >= max * 0.9 && count > 0 ? 'near' : 'ok'
}

export interface LimitStatus extends Limit {
  key: string
  count: number
  state: LimitState
}

/** The limit to show first: what is passed, then what is missing, then the nearest. */
export function worstLimit(
  rules: Record<string, unknown> | null | undefined,
  counts: Record<string, number> | null | undefined
): LimitStatus | null {
  const order: LimitState[] = ['over', 'under', 'near', 'ok']
  const all = Object.entries(rules ?? {}).flatMap(([key, rule]) => {
    if (!rule || typeof rule !== 'object') return []
    const limit = limitOf(rule)
    const count = counts?.[key] ?? 0
    const state = stateOf(limit, count)
    return state === 'none' ? [] : [{ key, count, state, ...limit }]
  })
  const part = ({ count, max, min }: LimitStatus): number =>
    max ? count / max : count / (min || 1)
  return (
    all.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || part(b) - part(a))[0] ??
    null
  )
}

export interface LimitPreset {
  id: string
  label: string
  rules: Record<string, { min?: number; max?: number }>
}

export const LIMIT_PRESETS: LimitPreset[] = [
  { id: 'post', label: 'Short post: 280 characters', rules: { characters: { max: 280 } } },
  {
    id: 'description',
    label: 'Web description: 160 characters',
    rules: { characters: { max: 160 } }
  },
  { id: 'abstract', label: 'Abstract: 250 words', rules: { words: { max: 250 } } },
  { id: 'essay', label: 'Essay: 500 to 1000 words', rules: { words: { min: 500, max: 1000 } } },
  { id: 'page', label: 'One page', rules: { pages: { max: 1 } } },
  { id: 'two', label: 'Two pages, as a CV', rules: { pages: { max: 2 } } }
]
