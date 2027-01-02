/** When a conditional text is shown. No imports: the smoke tests run this file alone. */
export type ConditionOp = 'is' | 'isNot' | 'contains' | 'filled' | 'empty' | 'more' | 'less'

export interface Condition {
  variable: string
  op: ConditionOp
  value: string
}

export const CONDITION_OPS: { id: ConditionOp; label: string; takesValue: boolean }[] = [
  { id: 'is', label: 'is', takesValue: true },
  { id: 'isNot', label: 'is not', takesValue: true },
  { id: 'contains', label: 'contains', takesValue: true },
  { id: 'filled', label: 'has a value', takesValue: false },
  { id: 'empty', label: 'is empty', takesValue: false },
  { id: 'more', label: 'is more than', takesValue: true },
  { id: 'less', label: 'is less than', takesValue: true }
]

/** The text of a variable: some keep an object, and some HTML. */
export function plainValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') {
    const { value: inner, url } = value as { value?: unknown; url?: unknown }
    return plainValue(inner ?? url ?? '')
  }
  return String(value)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 1,250.5 as 1 250,5: the last comma is a decimal one when one or two digits follow. */
function numberOf(text: string): number {
  const digits = text.replace(/\s/g, '')
  const isDecimalComma = /^-?[\d.]*,\d{1,2}$/.test(digits)
  const plain = isDecimalComma
    ? digits.replace(/\./g, '').replace(',', '.')
    : digits.replace(/,/g, '')
  return plain ? Number(plain) : NaN
}

export function isMet({ op, value: wanted = '' }: Condition, value: unknown): boolean {
  const text = plainValue(value)
  const a = text.toLocaleLowerCase()
  const b = wanted.trim().toLocaleLowerCase()
  const [x, y] = [numberOf(text), numberOf(wanted)]
  const isSame = a === b || (!Number.isNaN(x) && x === y)
  switch (op) {
    case 'isNot':
      return !isSame
    case 'contains':
      return a.includes(b)
    case 'filled':
      return a !== ''
    case 'empty':
      return a === ''
    case 'more':
      return x > y
    case 'less':
      return x < y
    default:
      return isSame
  }
}
