/**
 * A variable has a value per language (dynadoc#145): the document shows the
 * one of its own language, a translation the one of its locale, and a language
 * without a value the default.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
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

type WithConversions = Window & { conversions: string[] }

const inspector = (page: Page): Locator => page.locator('#variable-inspector-pane')
const values = (page: Page): Locator =>
  inspector(page).getByRole('group', { name: 'Values per language' })

async function setValue(page: Page, code: string, language: string, value: string): Promise<void> {
  const field = values(page).getByLabel(`Value in ${language}`, { exact: true })
  if (!(await field.count())) await values(page).getByLabel('Add a language').selectOption(code)
  await field.fill(value)
  await field.press('Enter')
}

/** Adds a translation from the bar of the document's files, and opens it. */
async function addTranslation(page: Page, code: string, name: string): Promise<Locator> {
  await page.locator('button:has(i.ph-translate):has(i.ph-plus)').first().click()
  await page.getByPlaceholder('Select Language...').first().fill(code)
  await page.getByRole('button', { name: new RegExp(`\\b${code} ${name}$`) }).click()
  await page.getByRole('button', { name: 'Confirm & Create' }).click()
  await page.getByRole('button', { name: new RegExp(`\\b${code}\\s+${name}$`) }).click()
  // The side-by-side view has an editor of its own, empty until a row is picked.
  const editor = page
    .locator('.tiptap.ProseMirror[contenteditable="true"]:visible')
    .filter({ has: page.locator('span[data-variable]') })
  await expect(editor).toBeVisible({ timeout: 60_000 })
  return editor
}

/**
 * Answers the converter, which the stub does not have, and keeps the HTML the
 * app sends it.
 */
async function answerConverter(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const conversions: string[] = []
    ;(window as unknown as WithConversions).conversions = conversions
    const send = window.fetch.bind(window)
    window.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      if (!url.endsWith('/api/document/convert')) return send(input, init)
      const file = (init?.body as FormData).get('file') as File
      conversions.push(await file.text())
      // No file: the app says the export failed, and has nothing to download.
      return Response.json({ ok: true, data: '' })
    }
  })
}

/** The text sent to the converter by the export buttons, with its line breaks. */
async function exported(page: Page, format: 'Word' | 'ODT'): Promise<string> {
  const word = page.locator('button:has(i.ph-file-doc)').first()
  const conversions = (): Promise<string[]> =>
    page.evaluate(() => (window as unknown as WithConversions).conversions)
  const before = (await conversions()).length
  await (format === 'Word' ? word : word.locator('xpath=following-sibling::button[1]')).click()
  await expect.poll(async () => (await conversions()).length).toBe(before + 1)
  await page.getByRole('button', { name: 'OK', exact: true }).click()
  const html = (await conversions())[before]
  return page.evaluate((source) => {
    const { body } = new DOMParser().parseFromString(source, 'text/html')
    body.querySelectorAll('br').forEach((br) => br.replaceWith('\n'))
    return body.textContent ?? ''
  }, html)
}

/** Replaces the text of the rich text editor on display; Enter between lines. */
async function writeRichText(page: Page, ...lines: string[]): Promise<void> {
  const box = page.locator('.modal-box').filter({ visible: true })
  await box.locator('.ProseMirror').click()
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Backspace')
  for (const [i, line] of lines.entries()) {
    if (i) await page.keyboard.press('Enter')
    await page.keyboard.type(line)
  }
  await box.getByRole('button', { name: 'Save' }).click()
}

/** Creates a rich text variable in the open inspector. */
async function createRichText(page: Page, name: string, ...lines: string[]): Promise<void> {
  const pane = inspector(page)
  await pane
    .getByPlaceholder(/^Variable Name/)
    .filter({ visible: true })
    .fill(name)
  await pane
    .locator('select:has(option[value="richtext"])')
    .filter({ visible: true })
    .first()
    .selectOption('richtext')
  await pane.getByRole('button', { name: 'Compose Rich Text...' }).filter({ visible: true }).click()
  await writeRichText(page, ...lines)
  await pane.getByRole('button', { name: 'Add', exact: true }).filter({ visible: true }).click()
}

/** Types `@name` at the caret and picks the variable of that name. */
async function insertVariable(page: Page, name: string): Promise<void> {
  await typeKeys(page, ` @${name}`)
  await expect(
    variableMenu(page)
      .getByRole('option', { name: new RegExp(`@?${name}`) })
      .first()
  ).toBeVisible()
  await page.keyboard.press('Enter')
}

/** Opens the settings of a variable; its values must be in view without scrolling. */
async function openValues(page: Page, name: string): Promise<void> {
  // The variables of "All my files" that other tests made are listed too.
  await inspector(page).getByPlaceholder('Filter variables...').fill(name)
  await inspector(page).getByTitle('Advanced settings').filter({ visible: true }).click()
  await expect(values(page)).toBeVisible()
  const pane = (await inspector(page).boundingBox())!
  const section = (await values(page).boundingBox())!
  expect(section.x).toBeGreaterThanOrEqual(pane.x)
  expect(section.x + section.width).toBeLessThanOrEqual(pane.x + pane.width)
}

test('a chip shows the value of the language of its text', async ({ page }) => {
  await answerConverter(page)
  const editor = await newTextDocument(page)
  const chips = editor.locator('span[data-variable]')
  const token = uniqueToken()
  await typeKeys(page, `${token} @client`)
  await createVariableFromMenu(page, 'Acme Ltd.')
  await expect(chips).toHaveText(['Acme Ltd.'])

  await page.getByRole('button', { name: 'Show right sidebar' }).click()
  await page.getByRole('button', { name: 'Variables Manager' }).click()
  await openValues(page, 'client')
  await setValue(page, 'fr', 'français', 'Acme SA')
  // No language set: the default, for every reader.
  await expect(chips).toHaveText(['Acme Ltd.'])

  await inspector(page).getByLabel('Document language').selectOption('fr-CH')
  await expect(chips).toHaveText(['Acme SA'])

  // The @ menu lists that value, with its language.
  await editor.getByText(token).click()
  await page.keyboard.press('End')
  await typeKeys(page, ' @cli')
  const row = variableMenu(page)
    .getByRole('option', { name: /@?client/ })
    .first()
  await expect(row).toContainText('Acme SA')
  await expect(row).toContainText('fr')
  await page.keyboard.press('Enter')
  await expect(chips).toHaveText(['Acme SA', 'Acme SA'])
  await typeKeys(page, ` fin${token}`)
  await expectSavedToDisk(`fin${token}`)
  expect(await exported(page, 'Word')).toContain(`${token} Acme SA`)

  // In a translation: the default while it has no value of its own.
  const english = await addTranslation(page, 'en', 'English')
  const englishChips = english.locator('span[data-variable]')
  await expect(englishChips).toHaveText(['Acme Ltd.', 'Acme Ltd.'])
  await setValue(page, 'en', 'English', 'Acme Limited')
  await expect(englishChips).toHaveText(['Acme Limited', 'Acme Limited'])

  // Exporting from its tab writes the translation, not the source.
  await english.getByText(token).first().click()
  await page.keyboard.press('End')
  await typeKeys(page, ` english${token}`)
  for (const format of ['Word', 'ODT'] as const) {
    const text = await exported(page, format)
    expect(text).toContain(`${token} Acme Limited`)
    expect(text).toContain(`english${token}`)
    expect(text).not.toContain('Acme SA')
  }

  // Print and PDF take the page as displayed: the translation alone.
  await page.emulateMedia({ media: 'print' })
  await expect(englishChips.first()).toBeVisible()
  await expect(englishChips.first()).toHaveCSS('color', 'rgb(0, 0, 0)')
  await expect(chips.first()).toBeHidden()
  await expect(page.getByRole('button', { name: 'Auto-Translate' })).toBeHidden()
  await page.emulateMedia({ media: null })

  // An edit of one language reaches its chips only.
  await setValue(page, 'fr', 'français', 'Acme France')
  await expect(chips).toHaveText(['Acme France', 'Acme France'])
  await expect(englishChips).toHaveText(['Acme Limited', 'Acme Limited'])

  // The document keeps its language, and the variable its values.
  await expectOpenDocumentPersisted()
  await page.waitForTimeout(1500)
  await page.reload()
  const source = page.getByRole('button', { name: /^.*Source/ }).first()
  await source.click({ timeout: 60_000 })
  await expect(textEditor(page).locator('span[data-variable]')).toHaveText(
    ['Acme France', 'Acme France'],
    { timeout: 60_000 }
  )
})

test('a rich text value emptied in a language gives the default again', async ({ page }) => {
  const editor = await newTextDocument(page)
  await page.getByRole('button', { name: 'Show right sidebar' }).click()
  await page.getByRole('button', { name: 'Variables Manager' }).click()
  await inspector(page).getByLabel('Document language').selectOption('fr')
  await createRichText(page, 'salut', 'Hello')
  await editor.click()
  await insertVariable(page, 'salut')
  const chip = editor.locator('span[data-variable="salut"]')
  await expect(chip).toHaveText('Hello')

  await openValues(page, 'salut')
  await values(page).getByLabel('Add a language').selectOption('fr')
  const french = values(page).getByRole('button', { name: 'Value in français', exact: true })
  await french.click()
  await writeRichText(page, 'Bonjour')
  await expect(chip).toHaveText('Bonjour')
  await french.click()
  await writeRichText(page, '')
  await expect(chip).toHaveText('Hello')
})

test('an export writes the text that the chips show', async ({ page }) => {
  await answerConverter(page)
  const editor = await newTextDocument(page)
  const chip = (name: string): Locator => editor.locator(`span[data-variable="${name}"]`)
  await typeKeys(page, '@codepostal')
  await createVariableFromMenu(page, '01234')
  await typeKeys(page, ' @zero')
  await createVariableFromMenu(page, '0')
  await typeKeys(page, ' @montant')
  await createVariableFromMenu(page, '1234.5')

  await page.getByRole('button', { name: 'Show right sidebar' }).click()
  await page.getByRole('button', { name: 'Variables Manager' }).click()
  await inspector(page).getByPlaceholder('Filter variables...').fill('montant')
  await inspector(page)
    .locator('tbody select:has(option[value="#,##0.00"])')
    .filter({ visible: true })
    .first()
    .selectOption('#,##0.00')
  await expect(chip('codepostal')).toHaveText('01234')
  await expect(chip('zero')).toHaveText('0')
  await expect(chip('montant')).toHaveText('1,234.50')

  await createRichText(page, 'adresse', 'Acme SA', 'Rue du Lac 1', '1000 Lausanne')
  await editor.click()
  await page.keyboard.press('Control+End')
  await insertVariable(page, 'adresse')
  await expect(chip('adresse').locator('p')).toHaveText([
    'Acme SA',
    'Rue du Lac 1',
    '1000 Lausanne'
  ])

  for (const format of ['Word', 'ODT'] as const) {
    const text = await exported(page, format)
    expect(text).toMatch(/01234\s+0\s+1,234\.50/)
    expect(text).toContain('Acme SA\nRue du Lac 1\n1000 Lausanne')
    expect(text).not.toContain('#REF!')
  }

  // Only a variable that does not exist is an error.
  await inspector(page).getByPlaceholder('Filter variables...').fill('')
  await editor.evaluate((element) => {
    type Insert = (content: unknown) => void
    const { commands } = (element as HTMLElement & { editor: { commands: Record<string, Insert> } })
      .editor
    commands.insertContent({ type: 'variable', attrs: { name: 'absente' } })
  })
  expect((await exported(page, 'Word')).match(/#REF!/g)).toHaveLength(1)
})
