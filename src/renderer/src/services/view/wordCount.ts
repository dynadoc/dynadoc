/** The words and letters of a text, counted as WPS and Word do. No imports, for the smoke tests. */

export interface TextCount {
  words: number
  /** With the spaces, without the ends of lines. */
  characters: number
  charactersNoSpaces: number
  /** Chinese, Japanese and Korean letters, which are a word each. */
  asian: number
  paragraphs: number
}

const ASIAN =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef]/gu

/** `text` has a line for each paragraph. An empty paragraph does not count. */
export function countText(text: string): TextCount {
  const asian = text.match(ASIAN)?.length ?? 0
  const words = (text.replace(ASIAN, ' ').match(/\S+/g)?.length ?? 0) + asian
  const line = text.replace(/[\r\n]+/g, '')
  // A letter outside of the basic plane, such as an emoji, is one letter.
  const length = (part: string): number => [...part].length
  return {
    words,
    characters: length(line),
    charactersNoSpaces: length(line.replace(/\s/g, '')),
    asian,
    paragraphs: text.split(/[\r\n]+/).filter((paragraph) => paragraph.trim()).length
  }
}
