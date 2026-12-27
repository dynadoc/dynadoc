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

type VariableExtension = {
  name: string
  options: unknown
  config: { toStaticHTML: (element: HTMLElement, options: unknown) => void }
}
type WithEditor = HTMLElement & {
  editor?: { extensionManager: { extensions: VariableExtension[] } }
}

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
  await page.getByRole('button', { name: new RegExp(`\\.${code}\\.json$`) }).click()
  // The side-by-side view has an editor of its own, empty until a row is picked.
  const editor = page
    .locator('.tiptap.ProseMirror[contenteditable="true"]:visible')
    .filter({ has: page.locator('span[data-variable]') })
  await expect(editor).toBeVisible({ timeout: 60_000 })
  return editor
}

/** What the PDF export and print put in the place of the editor's first chip. */
async function printed(editor: Locator): Promise<string | null> {
  return editor.evaluate((element) => {
    const extension = (element as WithEditor).editor!.extensionManager.extensions.find(
      ({ name }) => name === 'variable'
    )!
    const page = document.createElement('div')
    page.append(element.querySelector('.variable-chip[data-variable]')!.cloneNode(true))
    extension.config.toStaticHTML(page.firstElementChild as HTMLElement, extension.options)
    return page.textContent
  })
}

test('a chip shows the value of the language of its text', async ({ page }) => {
  const editor = await newTextDocument(page)
  const chips = editor.locator('span[data-variable]')
  const token = uniqueToken()
  await typeKeys(page, `${token} @client`)
  await createVariableFromMenu(page, 'Acme Ltd.')
  await expect(chips).toHaveText(['Acme Ltd.'])

  await page.getByRole('button', { name: 'Show right sidebar' }).click()
  await page.getByRole('button', { name: 'Variables Manager' }).click()
  // The variables of "All my files" that other tests made are listed too.
  await inspector(page).getByPlaceholder('Filter variables...').fill('client')
  await inspector(page).getByTitle('Advanced settings').filter({ visible: true }).click()
  await setValue(page, 'fr', 'français', 'Acme SA')
  // No language set: the default, for every reader.
  await expect(chips).toHaveText(['Acme Ltd.'])

  await inspector(page).getByLabel('Document language').selectOption('fr-CH')
  await expect(chips).toHaveText(['Acme SA'])
  expect(await printed(editor)).toBe('Acme SA')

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

  // In a translation: the default while it has no value of its own.
  const english = await addTranslation(page, 'en', 'English')
  const englishChips = english.locator('span[data-variable]')
  await expect(englishChips).toHaveText(['Acme Ltd.', 'Acme Ltd.'])
  await setValue(page, 'en', 'English', 'Acme Limited')
  await expect(englishChips).toHaveText(['Acme Limited', 'Acme Limited'])
  expect(await printed(english)).toBe('Acme Limited')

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
