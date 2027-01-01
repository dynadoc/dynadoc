/**
 * What some browsers do not have, for the app and for its libraries.
 *
 * Safari, so every browser of an iPhone or iPad, has no `requestIdleCallback`: the
 * editor asked for it at each Enter, failed there, and the new line was lost.
 * The others came with Chrome 92 to 110: older Android phones do not have them.
 */
type IdleCallback = (deadline: { didTimeout: boolean; timeRemaining: () => number }) => void

const scope = globalThis as unknown as Record<string, unknown>

if (typeof scope.requestIdleCallback !== 'function') {
  scope.requestIdleCallback = (callback: IdleCallback): number => {
    const start = performance.now()
    return setTimeout(
      () =>
        callback({
          didTimeout: false,
          timeRemaining: () => Math.max(0, 50 - (performance.now() - start))
        }),
      1
    ) as unknown as number
  }
  scope.cancelIdleCallback = (id: number): void => clearTimeout(id)
}

const addToArrays = (name: string, value: (this: unknown[], ...args: never[]) => unknown): void => {
  if (name in Array.prototype) return
  Object.defineProperty(Array.prototype, name, { value, configurable: true, writable: true })
}

addToArrays('at', function (index: number) {
  return this[index < 0 ? this.length + index : index]
})
addToArrays(
  'findLast',
  function (test: (value: unknown, index: number, all: unknown[]) => boolean) {
    for (let i = this.length - 1; i >= 0; i--) if (test(this[i], i, this)) return this[i]
    return undefined
  }
)
if (typeof (Object as { hasOwn?: unknown }).hasOwn !== 'function') {
  Object.defineProperty(Object, 'hasOwn', {
    value: (object: object, key: PropertyKey) => Object.prototype.hasOwnProperty.call(object, key),
    configurable: true,
    writable: true
  })
}
addToArrays('toSorted', function (compare?: (a: unknown, b: unknown) => number) {
  return [...this].sort(compare)
})
addToArrays('toReversed', function () {
  return [...this].reverse()
})
addToArrays('toSpliced', function (...args: [number, number, ...unknown[]]) {
  const copy = [...this]
  copy.splice(...args)
  return copy
})
addToArrays('with', function (index: number, value: unknown) {
  const at = index < 0 ? this.length + index : index
  if (at < 0 || at >= this.length) throw new RangeError('Invalid index')
  const copy = [...this]
  copy[at] = value
  return copy
})
