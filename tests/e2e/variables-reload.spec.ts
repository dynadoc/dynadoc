/**
 * A saved document with variables reopens with the same chips (dynadoc#156).
 *
 * The variable node only read the older `<var>` tag, so the saved
 * `<span class="variable-chip" data-variable="client">{client}</span>` came
 * back as styled text "{client}". In the app, the pass that turns "{name}" text
 * into chips hides it, but the new chip has lost its saved value and wears the
 * old one's attributes as a text style, so the test compares the document
 * itself, not only what shows.
 *
 * The browser's own copy of the document (Yjs in IndexedDB) is dropped before
 * the reload: the content must come from the saved file, as it does on another
 * device.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect, type Guard } from './support/fixtures'
import {
  createVariableFromMenu,
  expectOpenDocumentPersisted,
  expectSavedToDisk,
  newTextDocument,
  textEditor,
  typeKeys,
  uniqueToken,
  variableMenu
} from './support/app'

type JsonNode = {
  type: string
  attrs?: Record<string, unknown>
  marks?: unknown[]
  content?: JsonNode[]
}
type WithEditor = HTMLElement & { editor?: { getJSON: () => JsonNode } }

/** Every variable of the document, with the node that holds it and its marks. */
async function variables(editor: Locator): Promise<unknown[]> {
  const doc = await editor.evaluate((element) => (element as WithEditor).editor!.getJSON())
  const found: unknown[] = []
  const visit = (node: JsonNode): void => {
    for (const child of node.content ?? []) {
      if (child.type === 'variable') {
        found.push({
          in: node.type,
          marks: child.marks ?? [],
          name: child.attrs?.name,
          value: child.attrs?.value
        })
      }
      visit(child)
    }
  }
  visit(doc)
  return found
}

/**
 * Waits until the app has stopped calling the stub. The guard reads the body of
 * each refused call to know whether it is expected, and a reload discards it.
 */
async function stubCallsSettled(guard: Guard): Promise<void> {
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
  await guard.settle()
}

/** Reloads as a browser that never opened the document would. */
async function reloadWithoutLocalCopy(page: Page): Promise<void> {
  const names = await page.evaluate(async () =>
    (await indexedDB.databases()).map((database) => database.name ?? '')
  )
  expect(names.length, 'the editor keeps a local copy to drop').toBeGreaterThan(0)
  // Before any script of the app: these requests go ahead of its own.
  await page.addInitScript((list) => list.forEach((name) => indexedDB.deleteDatabase(name)), names)
  await page.reload()
}

test('variable chips are the same after a reload', async ({ page, guard }) => {
  const editor = await newTextDocument(page)
  const token = uniqueToken()
  await typeKeys(page, `${token} pour @client`)
  await createVariableFromMenu(page, 'ACME SARL')
  await typeKeys(page, ' code @code')
  await createVariableFromMenu(page, '01234')
  await typeKeys(page, ` fin${token}`)

  const expected = [
    { in: 'paragraph', marks: [], name: 'client', value: 'ACME SARL' },
    { in: 'paragraph', marks: [], name: 'code', value: '01234' }
  ]
  expect(await variables(editor)).toEqual(expected)
  await expectSavedToDisk(`fin${token}`)
  await expectOpenDocumentPersisted()
  await stubCallsSettled(guard)

  await reloadWithoutLocalCopy(page)
  const reopened = textEditor(page)
  await expect(reopened).toContainText(`fin${token}`, { timeout: 60_000 })
  await expect.poll(() => variables(reopened)).toEqual(expected)
  const chips = reopened.locator('span[data-variable]')
  await expect(chips).toHaveText(['ACME SARL', '01234'])

  // Still a live chip: it follows an edit of the variable.
  await reopened.getByText(`fin${token}`).click()
  await page.keyboard.press('End')
  await typeKeys(page, ' @cli')
  const menu = variableMenu(page)
  await menu.getByRole('button', { name: 'Edit "@client"' }).click()
  await menu.getByLabel('Value').fill('ACME Group')
  await menu.getByRole('button', { name: 'Update and insert' }).click()
  await expect(chips).toHaveText(['ACME Group', '01234', 'ACME Group'])
})
