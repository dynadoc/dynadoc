/**
 * The code of the document, beside it: HTML, Markdown and Pug show the same
 * document, and what is typed in one of them is in the document at once.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import { newTextDocument, textEditor } from './support/app'

const pane = (page: Page): Locator => page.getByRole('region', { name: 'Code of the document' })

/** The code as it is shown, in the order of the lines. */
const code = (page: Page): Promise<string> =>
  pane(page)
    .locator('.view-line')
    .evaluateAll((lines) =>
      lines
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
        .map((line) => (line.textContent || '').replace(/\u00a0/g, ' '))
        .join('\n')
        .trim()
    )

/** What the document holds, without the names the editor gives to its parts. */
const content = (page: Page): Promise<string> =>
  textEditor(page).evaluate((element) =>
    (element as unknown as { editor: { getHTML(): string } }).editor
      .getHTML()
      .replace(/ data-uuid="[^"]*"/g, '')
  )

async function openCode(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Code of the document' }).first().click()
  await expect(pane(page).locator('.view-line').first()).toBeVisible({ timeout: 60_000 })
}

const use = (page: Page, language: string): Promise<void> =>
  pane(page).getByRole('radio', { name: language }).click()

async function typeAfter(page: Page, line: string, text: string): Promise<void> {
  await pane(page).locator('.view-line').filter({ hasText: line }).first().click()
  await page.keyboard.press('End')
  await page.keyboard.type(text)
}

test('a document is written in Markdown, Pug and HTML in turn', async ({ page }) => {
  await newTextDocument(page)
  await page.keyboard.type('First')
  await openCode(page)

  await use(page, 'Markdown')
  await expect.poll(() => code(page)).toBe('First')
  await typeAfter(page, 'First', '\n\n## Title\n\nSome **bold** text')
  await expect(textEditor(page).locator('h2')).toHaveText('Title')
  await expect(textEditor(page).getByText('bold', { exact: true })).toHaveCSS('font-weight', '700')
  const written = await content(page)

  await use(page, 'Pug')
  await expect.poll(() => code(page)).toContain('h2 Title')
  expect(await content(page)).toBe(written)
  await typeAfter(page, 'h2 Title', ' two')
  await expect(textEditor(page).locator('h2')).toHaveText('Title two')

  await use(page, 'HTML')
  await expect.poll(() => code(page)).toMatch(/<h2[^>]*>Title two</)
  await use(page, 'Markdown')
  await expect.poll(() => code(page)).toContain('## Title two')
  await expect(textEditor(page).getByText('bold', { exact: true })).toHaveCSS('font-weight', '700')
})

test('the code follows what is typed in the document', async ({ page }) => {
  const editor = await newTextDocument(page)
  await page.keyboard.type('One')
  await openCode(page)
  await use(page, 'Markdown')
  await editor.locator('p').first().click()
  await page.keyboard.press('End')
  await page.keyboard.type(' and two')
  await expect.poll(() => code(page)).toBe('One and two')
})

test('a change the document refuses stays in the code, and goes in with the next one', async ({
  page
}) => {
  const editor = await newTextDocument(page)
  await page.keyboard.type('One')
  await openCode(page)
  await use(page, 'Markdown')
  await expect.poll(() => code(page)).toBe('One')

  // As a limit of the document does: nothing over ten letters is taken.
  await editor.evaluate((element) => {
    const { editor: tiptap } = element as unknown as {
      editor: {
        state: { plugins: { constructor: new (spec: object) => unknown }[] }
        registerPlugin: (plugin: unknown) => void
      }
    }
    const Plugin = tiptap.state.plugins[0].constructor
    tiptap.registerPlugin(
      new Plugin({
        filterTransaction: (transaction: { docChanged: boolean; doc: { textContent: string } }) =>
          !transaction.docChanged || transaction.doc.textContent.length <= 10
      })
    )
  })

  await typeAfter(page, 'One', ' and much more')
  const refused = pane(page).getByText('The document did not take this change')
  await expect(refused).toBeVisible()
  expect(await code(page)).toBe('One and much more')

  for (let letter = 0; letter < ' much more'.length; letter++)
    await page.keyboard.press('Backspace')
  await expect(editor.locator('p').first()).toHaveText('One and')
  await expect(refused).toBeHidden()
  expect(await code(page)).toBe('One and')
})
