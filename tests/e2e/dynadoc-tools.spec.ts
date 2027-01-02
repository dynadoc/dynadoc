/**
 * What only dynadoc has, in its own ribbon tab: protected texts, texts that
 * readers do not get, texts shown on a condition, editing rules and limits.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import {
  createVariableFromMenu,
  expectSavedToDisk,
  newTextDocument,
  savedOpenDocumentsText,
  textEditor,
  typeKeys,
  uniqueToken
} from './support/app'

type WithEditor = HTMLElement & {
  editor: {
    commands: { setContent: (html: string) => boolean }
    state: { doc: { descendants: (f: (node: TextNode, pos: number) => void) => void } }
    chain: () => WithEditor['editor']['chained']
    chained: {
      focus: () => WithEditor['editor']['chained']
      setTextSelection: (at: { from: number; to: number }) => WithEditor['editor']['chained']
      run: () => boolean
    }
  }
}
type TextNode = { isText: boolean; text?: string }
type WithConversions = Window & { conversions: string[] }

const write = (editor: Locator, html: string): Promise<unknown> =>
  editor.evaluate((dom, source) => (dom as WithEditor).editor.commands.setContent(source), html)

const select = (editor: Locator, text: string): Promise<unknown> =>
  editor.evaluate((dom, wanted) => {
    const { editor: tiptap } = dom as WithEditor
    let from = -1
    tiptap.state.doc.descendants((node, pos) => {
      const at = node.isText ? (node.text ?? '').indexOf(wanted) : -1
      if (from < 0 && at >= 0) from = pos + at
    })
    if (from < 0) throw new Error(`"${wanted}" is not in the document`)
    return tiptap
      .chain()
      .focus()
      .setTextSelection({ from, to: from + wanted.length })
      .run()
  }, text)

async function openTab(page: Page, name = 'Dynadoc'): Promise<void> {
  await page
    .locator('.ribbon-tab-list > button')
    .filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) })
    .click()
}

const tool = (page: Page, name: string): Locator =>
  page.locator('.ribbon-body').getByText(name, { exact: true }).first()

/** The icon of a tool with a menu: its name opens the menu. */
const main = (page: Page, name: string): Locator =>
  page.locator('.ribbon-body .rb-split').filter({ hasText: name }).locator('.rb-main')

const pane = (page: Page, name: string): Locator => page.locator(`[data-pane="${name}"]`)

/** Answers the converter, which the stub does not have, and keeps what it gets. */
async function answerConverter(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const conversions: string[] = []
    ;(window as unknown as WithConversions).conversions = conversions
    const send = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      if (!url.endsWith('/api/document/convert')) return send(input, init)
      conversions.push(await ((init?.body as FormData).get('file') as File).text())
      return Response.json({ ok: true, data: '' })
    }
  })
}

async function exportedToWord(page: Page): Promise<string> {
  await page.locator('button:has(i.ph-file-doc)').first().click()
  const read = (): Promise<string[]> =>
    page.evaluate(() => (window as unknown as WithConversions).conversions)
  await expect.poll(async () => (await read()).length).toBe(1)
  await page.getByRole('button', { name: 'OK', exact: true }).click()
  return (await read())[0]
}

test('a text is encrypted with a password, and opens with it, formatting included', async ({
  page
}) => {
  const editor = await newTextDocument(page)
  const secret = uniqueToken()
  await write(editor, `<p>Salary: <strong>${secret}</strong> euros.</p>`)
  await select(editor, secret)
  await openTab(page)
  await main(page, 'Protect').click()

  const panel = pane(page, 'protection')
  await panel.getByLabel('Password', { exact: true }).fill('blue sky')
  await panel.getByLabel('Hint (optional)').fill('Above us')
  await panel.getByRole('button', { name: 'Protect', exact: true }).click()
  const secured = editor.locator('.secured')
  await expect(secured).toHaveCount(1)
  await expect(editor).not.toContainText(secret)
  await expect(panel.locator('[data-protected="sealed"]')).toContainText('Above us')
  await expectSavedToDisk('shield')
  expect(savedOpenDocumentsText()).not.toContain(secret)

  const popover = page.locator('.covered-popover')
  await secured.click()
  await popover.getByLabel('Password').fill('grey sky')
  await popover.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(popover.getByText('This password does not open it.')).toBeVisible()
  await expect(editor).not.toContainText(secret)
  await popover.getByLabel('Password').fill('blue sky')
  await popover.getByRole('button', { name: 'Open', exact: true }).click()
  const opened = editor.locator('.secured-open').getByText(secret, { exact: true })
  await expect(opened).toHaveCSS('font-weight', '700')
  // Open here, and still encrypted in the file.
  expect(savedOpenDocumentsText()).not.toContain(secret)

  await page.keyboard.press('Escape')
  await panel.getByRole('button', { name: 'Cover again' }).click()
  await expect(editor).not.toContainText(secret)

  await panel.getByLabel('Password to open').fill('blue sky')
  await panel.getByRole('button', { name: 'Open', exact: true }).click()
  await panel.getByRole('button', { name: 'Remove protection' }).click()
  await expect(editor.locator('.secured')).toHaveCount(0)
  await expect(editor.getByText(secret, { exact: true })).toHaveCSS('font-weight', '700')
})

test('readers get no covered text, no note and no text whose condition is not met', async ({
  page
}) => {
  await answerConverter(page)
  const editor = await newTextDocument(page)
  await typeKeys(page, 'Plan: @plan')
  await createVariableFromMenu(page, 'basic')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await typeKeys(page, 'Covered words. Hidden words. Premium words. Basic words. Last words.')
  await openTab(page)

  await select(editor, 'Covered words')
  await main(page, 'Protect').click()
  const panel = pane(page, 'protection')
  await panel.getByRole('button', { name: 'Black out' }).click()
  await panel.getByText('Encrypt with a password').click()
  await panel.getByRole('button', { name: 'Protect', exact: true }).click()
  await expect(editor.locator('.secured[data-look="hidden"]')).toHaveCount(1)

  await select(editor, 'Hidden words')
  await main(page, 'Visibility').click()
  await expect(editor.locator('.covered-note')).toContainText('Hidden words')

  const popover = page.locator('.covered-popover')
  for (const [text, value] of [
    ['Premium words', 'premium'],
    ['Basic words', 'basic']
  ]) {
    await select(editor, text)
    await tool(page, 'Show when…').click()
    await popover.getByLabel('Value').fill(value)
    await popover.getByRole('button', { name: 'Save' }).click()
  }
  await expect(editor.locator('.is-condition-off')).toHaveText('Premium words')
  await expect(editor.locator('.is-condition-on')).toHaveText('Basic words')

  await tool(page, 'As a reader').click()
  await expect(editor.getByText('Premium words')).toBeHidden()
  await expect(editor.getByText('Hidden words')).toBeHidden()
  await expect(editor.getByText('Basic words')).toBeVisible()
  await page.locator('[data-reader-preview]').click()
  await expect(editor.getByText('Premium words')).toBeVisible()

  // One click in the page is enough, also after a panel had the keyboard.
  await editor.click({ delay: 60 })
  await expect(editor.locator('.selection')).toHaveCount(0)
  const html = await exportedToWord(page)
  for (const text of ['Covered words', 'Hidden words', 'Premium words']) {
    expect(html).not.toContain(text)
  }
  for (const text of ['Basic words', 'Last words', '█']) expect(html).toContain(text)
})

test('editing is restricted to reading, and only the password lifts it', async ({ page }) => {
  const editor = await newTextDocument(page)
  const word = uniqueToken()
  await typeKeys(page, word)
  await openTab(page)
  await tool(page, 'Restrict Editing').click()
  const panel = pane(page, 'protection')
  await panel.getByRole('radio', { name: /^Reading only/ }).click()
  await panel.getByLabel('Password to change it (optional)').fill('owner')
  await panel.getByRole('button', { name: 'Apply' }).click()
  await expect(page.locator('[data-restriction="read"]')).toBeVisible()

  // The panel is as high as the window: nothing moves to show it.
  const moved = await page.evaluate(() =>
    [...document.querySelectorAll('#secondary-side-bar, #secondary-side-bar *')]
      .concat(
        [...document.querySelectorAll('*')].filter((el) => el.querySelector('#secondary-side-bar'))
      )
      .filter((el) => el.scrollTop || el.scrollLeft)
      .map((el) => `${el.tagName}#${el.id}.${el.className} ${el.scrollTop} ${el.scrollLeft}`)
  )
  expect(moved).toEqual([])
  await editor.click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' more')
  await expect(page.getByText('Editing is restricted in this document.')).toBeVisible()
  await expect(editor).toHaveText(word)

  await panel.getByRole('radio', { name: /^Everything/ }).click()
  await panel.getByLabel('Password of this rule').fill('guest')
  await panel.getByRole('button', { name: 'Stop restricting' }).click()
  await expect(panel.getByText('This is not the password.')).toBeVisible()
  await panel.getByLabel('Password of this rule').fill('owner')
  await panel.getByRole('button', { name: 'Stop restricting' }).click()
  await expect(page.locator('[data-restriction]')).toHaveCount(0)
  await editor.click()
  await page.keyboard.press('ControlOrMeta+End')
  await typeKeys(page, ' more')
  await expect(editor).toHaveText(`${word} more`)
})

test('a limit can only be shown, and the status bar tells it', async ({ page }) => {
  const editor = await newTextDocument(page)
  await typeKeys(page, 'one two')
  await openTab(page)
  await tool(page, 'Limits').click()
  const panel = pane(page, 'limits')
  const words = panel.getByRole('group', { name: 'Words', exact: true })
  await words.getByLabel('Most').fill('3')
  await words.getByLabel('Most').press('Enter')
  await panel.getByRole('button', { name: 'Only show it' }).click()
  await editor.click()
  await page.keyboard.press('ControlOrMeta+End')
  await typeKeys(page, ' three four five')
  await expect(editor).toContainText('five')
  await expect(words).toContainText('2 too many')
  await expect(page.locator('[data-count="limit"]').filter({ visible: true })).toContainText('3')
})

test('the values of the variables are filled in like a form', async ({ page }) => {
  const editor = await newTextDocument(page)
  await typeKeys(page, 'Dear @client')
  await createVariableFromMenu(page, 'Acme')
  await openTab(page)
  await tool(page, 'All variables').click()
  const panel = pane(page, 'variables')
  await expect(panel.locator('[data-variable-item="client"] .variable-uses')).toHaveText('×1')
  await panel.getByRole('button', { name: 'Fill in the values' }).click()
  const field = panel.getByRole('region', { name: 'Fill in the values' }).getByLabel('client')
  await field.fill('Globex')
  await field.press('Enter')
  await expect(textEditor(page).locator('span[data-variable]')).toHaveText('Globex')
  await expect(editor).toContainText('Globex')
})
