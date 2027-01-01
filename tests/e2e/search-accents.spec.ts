/**
 * Whole word and Ignore accents in the Search sidebar (#138).
 *
 * The stub refuses `search:files` by design, so this test answers that one
 * call itself, with the result a search for the whole word would list. What it
 * guards is the client's half: the options the sidebar sends, and that a click
 * on a result selects that match in the open document, not another one. Which
 * text matches is covered by tests/smoke/text-match.test.mjs.
 */
import { test, expect } from './support/fixtures'
import { expectSavedToDisk, newTextDocument, typeKeys, uniqueToken } from './support/app'

type SearchPayload = { rootPath: string; query: string; [option: string]: unknown }

/** The Tiptap editor its root element carries, as far as this test uses it. */
type WithEditor = HTMLElement & {
  editor?: {
    state: {
      selection: { from: number; to: number }
      doc: { textBetween: (from: number, to: number) => string }
    }
  }
}

test('Ignore accents is sent to the search, and a click selects the listed match', async ({
  page
}) => {
  const token = uniqueToken()
  const before = `${token} Sociétés, une `
  const payloads: SearchPayload[] = []
  await page.route('**/api/ipc/invoke', async (route) => {
    // Uploads are multipart: only a JSON body names the search channel.
    if (!route.request().postData()?.includes('"search:files"')) return route.fallback()
    const payload: SearchPayload = route.request().postDataJSON().args[0]
    payloads.push(payload)
    const item = {
      line: 1,
      column: before.length + 1,
      length: 7,
      preview: `${before}société`,
      before,
      match: 'société',
      after: ''
    }
    const file = {
      file: 'index.html',
      path: `${payload.rootPath}/index.html`,
      relativePath: 'index.html',
      matches: 1,
      items: [item]
    }
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        ok: true,
        data: { ok: true, files: [file], totalMatches: 1, scannedFiles: 1, truncated: false }
      }
    })
  })

  const editor = await newTextDocument(page)
  await typeKeys(page, `${before}société`)
  await expectSavedToDisk(token)

  // The ribbon's Search button opens the Search sidebar on this document's folder.
  await page.getByText('Search', { exact: true }).first().click()
  // The sidebar wraps the pane in an element with the same id; the pane is the inner one.
  const pane = page.locator('#search-pane').last()
  await expect(pane).toBeVisible()
  await pane.getByTitle('Match Whole Word').click()
  await pane.getByTitle('Ignore Accents').click()
  await pane.getByPlaceholder('Search', { exact: true }).fill('societe')
  await expect
    .poll(() => payloads.at(-1))
    .toMatchObject({ query: 'societe', wholeWord: true, ignoreAccents: true })

  await pane.locator('.search-match-row').click()
  // "Sociétés" comes first but is another word: the match is the last one.
  await expect
    .poll(() =>
      editor.evaluate((element) => {
        const state = (element as WithEditor).editor?.state
        if (!state) return null
        const { from, to } = state.selection
        return [state.doc.textBetween(0, from), state.doc.textBetween(from, to)]
      })
    )
    .toEqual([before, 'société'])
})
