/**
 * Cuts a long text into pieces, so that saving one edit does not compress the
 * whole text again. Joined, the pieces are the text, byte for byte.
 *
 * A cut depends only on the block it is made before: adding a paragraph changes
 * one piece, and the others are copied from the previous file. Below the limit
 * a text stays one file, which is simpler to read by hand (measured: nothing to
 * gain under about 280 pages).
 */
const SPLIT_ABOVE = 1024 * 1024
const PIECE_MIN = 96 * 1024
const PIECE_MAX = 512 * 1024
const BLOCK_START = /<(?:p|h[1-6]|table|ul|ol|div|section|pre|blockquote)[\s>]/g

function hash(text: string, from: number, to: number): number {
  let value = 0x811c9dc5
  for (let i = from; i < to; i += 1) value = Math.imul(value ^ text.charCodeAt(i), 0x01000193)
  return (value ^ (value >>> 15)) >>> 0
}

export function splitText(text: string): string[] {
  if (text.length <= SPLIT_ABOVE) return [text]
  const pieces: string[] = []
  let start = 0
  for (const match of text.matchAll(BLOCK_START)) {
    const at = match.index
    const length = at - start
    if (length < PIECE_MIN) continue
    if (length < PIECE_MAX && hash(text, at, Math.min(at + 96, text.length)) % 64 !== 0) continue
    pieces.push(text.slice(start, at))
    start = at
  }
  pieces.push(text.slice(start))
  return pieces
}
