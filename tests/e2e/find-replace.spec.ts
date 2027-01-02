/**
 * Replace in the find bar of a text document.
 *
 * Guards dynadoc#140: a phrase split by formatting is found and replaced, a
 * variable chip is left alone, one undo reverts the replace, the ribbon's
 * Replace button opens this row rather than the multi-file search, and
 * replacing is off in Suggesting and Viewing modes. Each match is shown before
 * Replace changes it, and presentations keep a bar that only finds. The matching rules are
 * covered case by case in tests/smoke/find-replace.test.mjs.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import {
  createFromDashboard,
  createVariableFromMenu,
  expectSavedToDisk,
  newTextDocument,
  openApp,
  typeKeys,
  uniqueToken
} from './support/app'

/** The Tiptap editor its root element carries, as far as this test uses it. */
type WithEditor = HTMLElement & {
  editor?: {
    commands: {
      undo: () => boolean
      redo: () => boolean
      setContent: (content: string) => boolean
    }
  }
}

/**
 * Undo and redo go through the editor: until dynadoc#147 is fixed, one Ctrl+Z
 * undoes two steps.
 */
const history = (editor: Locator, step: 'undo' | 'redo'): Promise<boolean> =>
  editor.evaluate(
    (element, name) => Boolean((element as WithEditor).editor?.commands[name]()),
    step
  )

/**
 * Clicks a paragraph and moves to its end, until the editor really has its
 * caret there: a pending focus of the app can still put it back elsewhere.
 */
async function placeCaretAtEnd(page: Page, paragraph: Locator): Promise<void> {
  await expect(async () => {
    await paragraph.click()
    await page.keyboard.press('End')
    const placed = await paragraph.evaluate((element) => {
      const selection = document.getSelection()
      const editor = element.closest('.ProseMirror')
      return (
        document.activeElement === editor &&
        Boolean(selection?.isCollapsed && element.contains(selection.focusNode))
      )
    })
    expect(placed).toBe(true)
  }).toPass({ timeout: 15_000 })
}

/** Cmd+H hides the app on macOS, so Replace has other keys there. */
const REPLACE_KEYS = process.platform === 'darwin' ? 'Meta+Alt+f' : 'Control+h'

const findBar = (page: Page): Locator => page.locator('.find-bar').filter({ visible: true })

test('replaces a phrase split by formatting, in one undo step', async ({ page }) => {
  const editor = await newTextDocument(page)
  const token = uniqueToken()
  await typeKeys(page, 'Acme Corp')
  await page.keyboard.press('Enter')
  await typeKeys(page, `Acme Corp ${token} `)
  // Bold "Corp" in the first line.
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('End')
  for (let i = 0; i < 'Corp'.length; i++) await page.keyboard.press('Shift+ArrowLeft')
  await page
    .getByTitle(/^Bold —/)
    .first()
    .click()
  const bold = editor.locator('[style*="font-weight"]')
  await expect(bold).toHaveText('Corp')
  // The chip comes last: it is inserted after its menu closes, and takes the
  // caret with it, so nothing that depends on the caret may follow too soon.
  await placeCaretAtEnd(page, editor.locator('p').last())
  await typeKeys(page, '@acme')
  await createVariableFromMenu(page, 'Acme Corp', { name: `acme${token}` })
  await expect(editor.locator('p').last()).toHaveText(/Acme Corp.*Acme Corp/)
  const before = await editor.innerText()
  // Saved means these edits are an undo step of their own.
  await expectSavedToDisk('font-weight')
  await expectSavedToDisk(`acme${token}`)
  await expect(editor).toBeFocused()

  await page.keyboard.press(REPLACE_KEYS)
  const bar = findBar(page)
  await expect(bar.getByPlaceholder('Find', { exact: true })).toBeFocused()
  await typeKeys(page, 'acme corp')
  await expect(bar).toContainText('1 / 2')

  // The shortcut brings the keyboard to the replace field once there is a query.
  await page.keyboard.press(REPLACE_KEYS)
  await expect(bar.getByLabel('Replace with')).toBeFocused()
  await typeKeys(page, 'Globex')
  await page.keyboard.press('Enter')
  await expect(editor).toContainText('Globex')
  await expect(bold).toHaveCount(0)
  await expect(bar).toContainText('1 / 1')
  expect(await history(editor, 'undo')).toBe(true)
  await expect(bold).toHaveText('Corp')

  await bar.getByRole('button', { name: 'Replace all' }).click()
  await expect(editor).toContainText(`Globex ${token}`)
  await expect(bar).toContainText('No results')
  // The chip still shows its value.
  await expect(editor).toContainText('Acme Corp')

  expect(await history(editor, 'undo')).toBe(true)
  await expect.poll(() => editor.innerText()).toBe(before)
  expect(await history(editor, 'redo')).toBe(true)
  await expectSavedToDisk(`Globex ${token}`)

  await bar.getByLabel('Replace with').press('Escape')
  await expect(bar).toHaveCount(0)
})

test('the ribbon opens the row, which is off when viewing and tracked when suggesting', async ({
  page
}) => {
  const editor = await newTextDocument(page)
  await typeKeys(page, 'Acme')

  await page.getByTitle(/^Replace —/).click()
  const bar = findBar(page)
  const field = bar.getByLabel('Replace with')
  const all = bar.getByRole('button', { name: 'Replace all' })
  await expect(field).toBeEnabled()
  await expect(bar.getByPlaceholder('Find', { exact: true })).toBeFocused()
  await typeKeys(page, 'Acme')
  await expect(bar).toContainText('1 / 1')

  const pickMode = async (from: string, to: string): Promise<void> => {
    await page.getByRole('button', { name: `Mode: ${from}` }).click()
    await page.getByRole('menuitemradio', { name: to }).click()
    await expect(page.getByRole('button', { name: `Mode: ${to}` })).toBeVisible()
  }
  await pickMode('Editing', 'Suggesting')
  await expect(all).toBeEnabled()
  await pickMode('Suggesting', 'Viewing')
  await expect(all).toBeDisabled()
  await expect(field).toBeDisabled()
  await expect(bar).toContainText('Replace is off in Viewing mode.')
  await pickMode('Viewing', 'Suggesting')
  await field.fill('Initech')
  await all.click()
  await expect(editor.locator('del[data-change]')).toHaveText('Acme')
  await expect(editor.locator('ins[data-change]')).toHaveText('Initech')
  expect(await history(editor, 'undo')).toBe(true)
  await expect(editor).toHaveText('Acme')

  await pickMode('Suggesting', 'Editing')
  await expect(all).toBeEnabled()

  await field.fill('Globex')
  await all.click()
  await expect(editor).toHaveText('Globex')
})

test('each match is shown while the keyboard stays in the bar', async ({ page }) => {
  const editor = await newTextDocument(page)
  // One match at the start, one in the middle and one at the end.
  const lines = Array.from({ length: 121 }, (_, i) => `<p>${i % 60 ? 'line' : 'needle'} ${i}</p>`)
  await editor.evaluate(
    (element, html) => (element as WithEditor).editor?.commands.setContent(html),
    lines.join('')
  )
  await expect(editor).toContainText('needle 120')
  const line = (text: string): Locator => editor.getByText(text, { exact: true })
  await expect(line('needle 60')).not.toBeInViewport()

  await editor.click({ position: { x: 100, y: 70 } })
  await page.keyboard.press(REPLACE_KEYS)
  const bar = findBar(page)
  await expect(bar.getByPlaceholder('Find', { exact: true })).toBeFocused()
  await typeKeys(page, 'needle')
  await expect(bar).toContainText('1 / 3')
  await page.keyboard.press(REPLACE_KEYS)
  const field = bar.getByLabel('Replace with')
  await expect(field).toBeFocused()
  await typeKeys(page, 'X')

  await page.keyboard.press('Enter')
  await expect(line('X 0')).toHaveCount(1)
  await expect(line('needle 60')).toBeInViewport({ ratio: 1 })
  await expect(field).toBeFocused()
  await expect(bar).toBeInViewport({ ratio: 1 })

  await page.keyboard.press('Enter')
  await expect(line('X 60')).toHaveCount(1)
  await expect(line('needle 120')).toBeInViewport({ ratio: 1 })
  await expect(field).toBeFocused()

  // Up again: the match must not end up under the bar.
  await bar.getByPlaceholder('Find', { exact: true }).fill('X')
  await expect(line('X 0')).toBeInViewport({ ratio: 1 })
  await bar.getByTitle('Next match (Enter)').click()
  await expect(line('X 60')).toBeInViewport({ ratio: 1 })
  await bar.getByTitle('Previous match (Shift+Enter)').click()
  await expect(line('X 0')).toBeInViewport({ ratio: 1 })
  await bar.getByTitle('Next match (Enter)').click()
  await bar.getByPlaceholder('Find', { exact: true }).fill('line 30')
  await expect(line('line 30')).toBeInViewport({ ratio: 1 })
  const barBox = await bar.boundingBox()
  const lineBox = await line('line 30').boundingBox()
  expect(lineBox!.y).toBeGreaterThanOrEqual(barBox!.y + barBox!.height)
})

test('a presentation keeps a bar that only finds', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Presentation')
  await expect(page.locator('.konvajs-content').first()).toBeVisible({ timeout: 60_000 })
  const deck = page.locator('.tiptap.ProseMirror.rm-with-pagination').first()

  // The text under the slides. A new deck starts with its slide selected, and
  // the shortcuts do not reach the editor then.
  const paragraph = deck.locator(':scope > p').last()
  await placeCaretAtEnd(page, paragraph)
  await typeKeys(page, 'Acme')
  await expect(paragraph).toHaveText('Acme')
  await expect(deck).toBeFocused()
  await page.keyboard.press(REPLACE_KEYS)
  await expect(page.locator('.find-bar')).toHaveCount(0)

  await expect(deck).toBeFocused()
  await page.keyboard.press('ControlOrMeta+f')
  const bar = findBar(page)
  await expect(bar.getByPlaceholder('Find', { exact: true })).toBeFocused()
  await typeKeys(page, 'acme')
  await expect(bar).toContainText('1 / 1')
  await page.keyboard.press(REPLACE_KEYS)
  await expect(bar.getByTitle('Show or hide replace')).toHaveCount(0)
  await expect(bar.getByLabel('Replace with')).toHaveCount(0)
})

test('an empty replacement deletes in a table, and an included file is left alone', async ({
  page
}) => {
  const editor = await newTextDocument(page)
  await editor.evaluate((element) =>
    (element as WithEditor).editor?.commands.setContent(
      '<p>Intro Acme</p>' +
        '<table><tr><td>one Acme two three four</td></tr><tr><td>five Acme six seven</td></tr></table>' +
        '<include><p>Included Acme text</p></include><p>End</p>'
    )
  )
  const cells = editor.locator('td')
  await expect(cells).toHaveText(['one Acme two three four', 'five Acme six seven'])
  const included = editor.getByText('Included Acme text')
  await expect(included).toBeVisible()
  const intro = editor.locator('p').first()
  await placeCaretAtEnd(page, intro)

  await page.keyboard.press(REPLACE_KEYS)
  const bar = findBar(page)
  await expect(bar.getByPlaceholder('Find', { exact: true })).toBeFocused()
  await typeKeys(page, 'Acme ')
  await expect(bar).toContainText('1 / 3')
  await expect(bar).toContainText('1 not replaceable')

  // Next selects a match in the table, then Replace deletes it.
  await bar.getByTitle('Next match (Enter)').click()
  await expect(bar).toContainText('2 / 3')
  await bar.getByRole('button', { name: 'Replace', exact: true }).click()
  await expect(cells).toHaveText(['one Acme two three four', 'five six seven'])
  expect(await history(editor, 'undo')).toBe(true)
  await expect(cells).toHaveText(['one Acme two three four', 'five Acme six seven'])

  await bar.getByRole('button', { name: 'Replace all' }).click()
  await expect(cells).toHaveText(['one two three four', 'five six seven'])
  await expect(included).toBeVisible()
  await expect(bar).toContainText('1 / 1')
  await expect(page.getByText('Delete embedded content?')).toHaveCount(0)

  expect(await history(editor, 'undo')).toBe(true)
  await expect(cells).toHaveText(['one Acme two three four', 'five Acme six seven'])
  await expect(page.getByText('Delete embedded content?')).toHaveCount(0)
})
