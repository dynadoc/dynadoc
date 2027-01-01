/** The words and the characters of a text, also for languages without spaces. */
export function countText(text: string, locale?: string): { words: number; characters: number } {
  const characters = [...text.replace(/[\r\n]/g, '')].length
  if (typeof Intl.Segmenter !== 'function') {
    return { words: text.split(/\s+/).filter(Boolean).length, characters }
  }
  let words = 0
  for (const part of new Intl.Segmenter(locale, { granularity: 'word' }).segment(text)) {
    if (part.isWordLike) words += 1
  }
  return { words, characters }
}
