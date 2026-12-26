/**
 * Find Variable Usages, from the file tree to the chip (dynadoc#139).
 *
 * Variable mode used to search the text "{{client}}", which no document
 * contains. The stub refuses `search:files` by design, so the test answers it
 * with the module the desktop app searches with, on what the app really saved.
 */
import type { Locator, Page } from '@playwright/test'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { findVariableUsages, normalizeVariableQuery } from '../../src/main/search/variableSearch'
import { STUB_ROOT } from './support/env'
import { test, expect, type Guard } from './support/fixtures'
import {
  createFromDashboard,
  createVariableFromMenu,
  dashboardHeading,
  expectSavedToDisk,
  newTextDocument,
  textEditor,
  typeKeys,
  uniqueToken,
  variableMenu
} from './support/app'

type SearchPayload = { mode?: string; query: string; rootPath: string }

/** Plays the bridge's part of the search, and records what the app asked for. */
async function answerSearches(
  page: Page,
  token: string,
  bridge: { knowsVariables: boolean }
): Promise<SearchPayload[]> {
  const asked: SearchPayload[] = []
  await page.route('**/api/ipc/invoke', async (route) => {
    // Uploads go through the same route as multipart bodies, not JSON.
    const body = route.request().postData() ?? ''
    if (!body.startsWith('{')) return route.fallback()
    const call = JSON.parse(body) as { channel?: string; args?: SearchPayload[] }
    if (call.channel !== 'search:files') return route.fallback()
    const payload = call.args![0]
    asked.push(payload)
    const files = readdirSync(STUB_ROOT, { recursive: true, encoding: 'utf8' })
      .filter((name) => path.basename(name) === 'index.html')
      .map((name) => ({ name, html: readFileSync(path.join(STUB_ROOT, name), 'utf8') }))
      .filter(({ html }) => html.includes(token))
      .map(({ name, html }) => {
        const items = findVariableUsages(html, normalizeVariableQuery(payload.query))
        const file = name.replaceAll('\\', '/')
        const relativePath = path.posix.relative(payload.rootPath, file)
        return { file: 'index.html', path: file, relativePath, matches: items.length, items }
      })
      .filter(({ items }) => items.length > 0)
    const data = {
      ok: true,
      ...(bridge.knowsVariables ? { mode: payload.mode } : {}),
      files,
      totalMatches: files.reduce((sum, file) => sum + file.matches, 0),
      scannedFiles: files.length,
      truncated: false
    }
    return route.fulfill({ json: { ok: true, data } })
  })
  return asked
}

/** The type and name of the node the editor has selected, if any. */
async function selectedNode(editor: Locator): Promise<unknown> {
  return editor.evaluate((element) => {
    type Selection = { node?: { type: { name: string }; attrs: { name: string } } }
    const { selection } = (element as HTMLElement & { editor: { state: { selection: Selection } } })
      .editor.state
    return selection.node ? [selection.node.type.name, selection.node.attrs.name] : null
  })
}

function allowOpeningResults(guard: Guard): void {
  const why = 'opening any search result, text or variable, probes the entry file as a folder.'
  guard.allowStubFailure('fs:readdir', /\/index\.html$/, /^ENOTDIR/, why)
  guard.allowStubFailure('fs:mkdirSync', /\/index\.html$/, /^EEXIST/, why)
}

/**
 * Closes the only tab, once the app has stopped calling the stub: a save that
 * ends after the click puts the document back in the list of tabs.
 */
async function closeOnlyTab(page: Page, guard: Guard): Promise<void> {
  let seen = -1
  await expect
    .poll(
      () => {
        const quiet = guard.stubCalls.length === seen
        seen = guard.stubCalls.length
        return quiet
      },
      { message: 'the app stops calling the stub', intervals: [1500], timeout: 30_000 }
    )
    .toBe(true)
  await page.locator('.ph-x').first().click()
  await expect(dashboardHeading(page)).toBeVisible()
}

/** Opens variable mode from the file tree of the active document; returns its input. */
async function findVariableUsagesFromTree(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Show left sidebar' }).click()
  await page.getByTitle('Explorer', { exact: true }).first().click()
  await page.getByText('vars.json', { exact: true }).first().click({ button: 'right' })
  await page.getByText('Variables & Includes').first().hover()
  await page.getByText('Find Variable Usages').first().click()
  return page.getByPlaceholder('Variable key…')
}

test('Find Variable Usages lists the chips and selects them', async ({ page, guard }) => {
  allowOpeningResults(guard)

  const editor = await newTextDocument(page)
  const chips = editor.locator('span[data-variable]')
  const token = uniqueToken()
  await typeKeys(page, `${token} le client @client`)
  await createVariableFromMenu(page, 'ACME SARL')
  await typeKeys(page, ' et @cli')
  await expect(
    variableMenu(page)
      .getByRole('option', { name: /@?client/ })
      .first()
  ).toBeVisible()
  await page.keyboard.press('Enter')
  await typeKeys(page, ` fin${token}`)
  await expect(chips).toHaveCount(2)
  await expectSavedToDisk(`fin${token}`)

  const bridge = { knowsVariables: true }
  const asked = await answerSearches(page, token, bridge)
  const query = await findVariableUsagesFromTree(page)
  const results = page.locator('.search-match-row')
  const labels = results.locator('mark')
  for (const text of ['client', '@client', '{client}', '{{client}}']) {
    await query.fill('')
    await expect(results).toHaveCount(0)
    await query.fill(text)
    await expect(labels).toHaveText(['@client', '@client'])
    expect(asked.at(-1)).toMatchObject({ mode: 'variable', query: text })
  }
  await expect(page.getByTitle('Use Regular Expression')).toHaveCount(0)

  for (const index of [1, 0]) {
    await results.nth(index).click()
    await expect(chips.nth(index)).toHaveClass(/search-hit-active/)
    await expect(chips.nth(index)).toHaveClass(/ProseMirror-selectednode/)
    await expect(chips.nth(1 - index)).not.toHaveClass(/search-hit-active/)
    expect(await selectedNode(editor)).toEqual(['variable', 'client'])
  }
  await expect(chips).toHaveText(['ACME SARL', 'ACME SARL'])

  // A bridge that ignores the mode answers with a text search: not usages.
  bridge.knowsVariables = false
  await query.fill('@client')
  await expect(page.getByText('Finding variables is not available here.')).toBeVisible()
  await expect(results).toHaveCount(0)

  await page.getByRole('button', { name: 'Leave variable mode' }).click()
  await expect(page.getByTitle('Use Regular Expression')).toBeVisible()
  await expect.poll(() => asked.at(-1)?.mode).toBe('text')
})

test('a result in a closed document opens it and selects the chip', async ({ page, guard }) => {
  allowOpeningResults(guard)
  const closed = await newTextDocument(page)
  const token = uniqueToken()
  await typeKeys(page, `${token} pour @client`)
  await createVariableFromMenu(page, 'ACME SARL')
  await typeKeys(page, ' et @cli')
  await expect(
    variableMenu(page)
      .getByRole('option', { name: /@?client/ })
      .first()
  ).toBeVisible()
  await page.keyboard.press('Enter')
  await typeKeys(page, ` fin${token}`)
  await expect(closed.locator('span[data-variable]')).toHaveCount(2)
  await expectSavedToDisk(`fin${token}`)
  await closeOnlyTab(page, guard)

  // The search starts from another document, which has a chip of that name too.
  await createFromDashboard(page, 'Document')
  const other = textEditor(page)
  await expect(other).toBeVisible({ timeout: 60_000 })
  await other.click()
  await typeKeys(page, 'Autre @client')
  await createVariableFromMenu(page, 'Autre SA')
  await typeKeys(page, ' ici')
  await expect(other.locator('span[data-variable]')).toHaveCount(1)
  await answerSearches(page, token, { knowsVariables: true })
  const query = await findVariableUsagesFromTree(page)
  await query.fill('client')
  const results = page.locator('.search-match-row')
  await expect(results).toHaveCount(2)

  await results.nth(1).click()
  const reopened = page.locator('.tiptap.ProseMirror', { hasText: `fin${token}` })
  const chips = reopened.locator('span[data-variable]')
  await expect(chips).toHaveCount(2, { timeout: 60_000 })
  await expect(chips.nth(1)).toHaveClass(/search-hit-active/)
  // Still there once the document has finished loading.
  await page.waitForTimeout(3000)
  await expect(chips.nth(1)).toHaveClass(/search-hit-active/)
  await expect(chips.nth(1)).toHaveClass(/ProseMirror-selectednode/)
  await expect(chips.nth(0)).not.toHaveClass(/search-hit-active/)
  expect(await selectedNode(reopened)).toEqual(['variable', 'client'])
})
