import { extractTextBlocks } from './documentText'
import { findVariableCandidates, type SuggestionDocument } from './findCandidates'

/** One document at a time, then the search: the page never holds all the HTML. */
export type SuggestionsRequest =
  { type: 'document'; id: string; html: string } | { type: 'find'; existingValues: string[] }

const documents: SuggestionDocument[] = []

self.onmessage = ({ data }: MessageEvent<SuggestionsRequest>) => {
  if (data.type === 'document') {
    documents.push({ id: data.id, blocks: extractTextBlocks(data.html) })
    return
  }
  // They were read in any order; the answer does not depend on it.
  documents.sort((a, b) => (a.id < b.id ? -1 : 1))
  self.postMessage(findVariableCandidates(documents, { existingValues: data.existingValues }))
}
