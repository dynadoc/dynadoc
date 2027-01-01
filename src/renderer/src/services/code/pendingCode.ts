// Code that was typed a moment ago and is not in the document yet. Saving
// asks for it first, so the last letters are never left out of the file.

const waiting = new Set<() => void>()

export function onBeforeSave(flush: () => void): () => void {
  waiting.add(flush)
  return () => waiting.delete(flush)
}

export function flushPendingCode(): void {
  for (const flush of waiting) {
    try {
      flush()
    } catch (error) {
      console.error('The code could not be used', error)
    }
  }
}
