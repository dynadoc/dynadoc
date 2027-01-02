// The words and letters of a text, as WPS and Word count them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'esbuild'

const { outputFiles } = await build({
  entryPoints: [
    new URL('../../src/renderer/src/services/view/wordCount.ts', import.meta.url).pathname
  ],
  bundle: true,
  format: 'esm',
  write: false
})
const { countText } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
)

test('words are what is between spaces, and lines are not letters', () => {
  assert.deepEqual(countText("It's a well-known  word.\n\nDeux mots"), {
    words: 6,
    characters: 33,
    charactersNoSpaces: 28,
    asian: 0,
    paragraphs: 2
  })
  assert.equal(countText('').words, 0)
  assert.equal(countText(' \n ').paragraphs, 0)
})

test('each Asian letter is a word, next to the words of other languages', () => {
  const { words, asian, characters } = countText('日本語 test 한국')
  assert.deepEqual({ words, asian, characters }, { words: 6, asian: 5, characters: 11 })
})

test('a letter of two units is one letter', () => {
  assert.equal(countText('a😀b').characters, 3)
})
