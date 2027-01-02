import type { Node as ProseMirrorNode } from '@tiptap/pm/model'

/** What a document holds: characters, words, sentences, nodeCount, and one entry per node type. */
export type ContentCounts = Record<string, number>

// Chinese and Japanese have no spaces: each character is a word, as in Word.
// Elsewhere a word may hold an apostrophe, a hyphen or a decimal point.
const WORD =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{N}\p{M}_])+(?:['’.,-](?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{N}\p{M}_])+)*/gu
const SENTENCE = /[.!?]+(?=\s|$)|[。！？]+/g

const matches = (text: string, pattern: RegExp): number => text.match(pattern)?.length ?? 0

export const countWords = (text: string): number => matches(text, WORD)

// Nodes never change: an edit makes new ones along its path only. Keeping the
// counts of each node means a keystroke counts one paragraph again.
const known = new WeakMap<ProseMirrorNode, ContentCounts>()

function add(total: ContentCounts, more: ContentCounts): void {
  for (const key in more) total[key] = (total[key] ?? 0) + more[key]
}

/** The text of a paragraph, without what is deleted with tracking. */
function textOf(block: ProseMirrorNode, object: string): string {
  let text = ''
  block.descendants((node) => {
    if (node.marks.some((mark) => mark.type.name === 'deletion')) return false
    text += node.isText ? node.text : node.isLeaf ? object : ''
    return true
  })
  return text
}

/** Counts what is inside a node, without the node itself. */
export function countContent(node: ProseMirrorNode): ContentCounts {
  const cached = known.get(node)
  if (cached) return cached

  const counts: ContentCounts = {}
  if (node.isTextblock) {
    // The whole paragraph at once: formatting may cut a word in two.
    const text = textOf(node, ' ')
    counts.characters = textOf(node, '').length
    counts.words = countWords(text)
    counts.sentences = matches(text, SENTENCE)
    node.descendants((child) => {
      if (!child.isText) add(counts, { nodeCount: 1, [child.type.name]: 1 })
    })
  } else {
    node.forEach((child) => {
      add(counts, countContent(child))
      if (!child.isText) add(counts, { nodeCount: 1, [child.type.name]: 1 })
    })
  }
  known.set(node, counts)
  return counts
}
