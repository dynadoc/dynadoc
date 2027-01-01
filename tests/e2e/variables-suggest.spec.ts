/**
 * "Suggest variables": the values that repeat in the documents of a folder.
 *
 * Guards (#146):
 *   - the list has the repeated values with their counts, and nothing is
 *     written before "Replace with variables";
 *   - an accepted value becomes a chip of one shared variable in every document,
 *     one undo gives a document its text back, and an edit of the variable
 *     changes them all;
 *   - an occurrence whose formatting changes in the middle stays as text;
 *   - Cancel stops a scan.
 *
 * The three documents are written on the stub's drive, in a folder of their
 * own: what other tests left on the drive is not in the list.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import {
  documentTabs,
  expectSavedToDisk,
  openApp,
  switchToTab,
  textEditor,
  typeKeys,
  uniqueToken,
  variableMenu
} from './support/app'
import { STUB_ROOT } from './support/env'

/** Writes documents in `home/<folder>/`; returns the path of each index.html. */
function writeDocuments(folder: string, pages: string[]): string[] {
  return pages.map((html, index) => {
    const directory = path.join(STUB_ROOT, 'home', folder, `Doc ${index + 1}`)
    mkdirSync(directory, { recursive: true })
    const file = path.join(directory, 'index.html')
    writeFileSync(file, html)
    // What makes it a document for the app, and not a web page.
    writeFileSync(path.join(directory, 'index.config.json'), '{}')
    return file
  })
}

/** Runs "Suggest variables" from the menu of a folder of the drive. */
async function suggestFromFolder(page: Page, folder: string): Promise<Locator> {
  await page.getByRole('button', { name: 'Show left sidebar' }).click()
  await page.getByTitle('Drive', { exact: true }).first().click()
  await page.locator('#drive-pane').getByText('home', { exact: true }).click()
  await page.getByText(folder, { exact: true }).first().click({ button: 'right' })
  await page.getByText('Suggest variables', { exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Variable suggestions' })
  await expect(dialog).toBeVisible()
  return dialog
}

/** The variables shared by all the files, as saved on the drive. */
function savedGlobalVariables(): string {
  return readdirSync(STUB_ROOT, { recursive: true, encoding: 'utf8' })
    .filter((name) => path.basename(name) === 'global-vars.json')
    .map((name) => readFileSync(path.join(STUB_ROOT, name), 'utf8'))
    .join('\n')
}

test('repeated values of a folder become one variable', async ({ page }) => {
  test.slow()
  const token = uniqueToken()
  const company = `ACME ${token} SARL`
  const address = `Rue ${token} 12, 69000 Lyon`
  const name = `client_${token}`
  const pages = [
    `<p>Contrat avec ${company}, situé ${address}.</p><p>Signé par ${company}</p>`,
    `<p>Facture pour <strong>${company}</strong></p><p>${address}</p>`,
    `<p>Devis de ${company}</p><p>ACME <em>${token}</em> SARL</p><p>${address}</p>`
  ]
  const files = writeDocuments(`contrats-${token}`, pages)
  // A web page in the folder is not a document: it is not counted.
  const site = path.join(STUB_ROOT, 'home', `contrats-${token}`, 'site')
  mkdirSync(site)
  writeFileSync(path.join(site, 'index.html'), pages[0])

  await openApp(page)
  const dialog = await suggestFromFolder(page, `contrats-${token}`)
  const rows = dialog.getByTestId('variable-suggestion')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText(company)
  await expect(rows.nth(0)).toContainText('4 times in 3 documents')
  await expect(rows.nth(0)).toContainText('1 with mixed formatting, left as text')
  await expect(rows.nth(1)).toContainText(address)
  await expect(rows.nth(1)).toContainText('3 times in 3 documents')

  await rows.nth(0).getByRole('checkbox', { name: company }).check()
  await rows.nth(0).getByLabel('Variable Name').fill(name)
  await expect(rows.nth(0).getByLabel('Scope')).toHaveValue('desktop')
  // Nothing is written, nor opened, until the replacement is asked for.
  expect(files.map((file) => readFileSync(file, 'utf8'))).toEqual(pages)
  expect(files.some((file) => existsSync(path.join(path.dirname(file), 'vars.json')))).toBe(false)
  expect(savedGlobalVariables()).not.toContain(token)
  await expect(documentTabs(page)).toHaveCount(0)

  await dialog.getByRole('button', { name: 'Replace with variables' }).click()
  await expect(dialog.getByText('4 replacements in 3 documents, 1 skipped')).toBeVisible({
    timeout: 90_000
  })
  const outcomes = dialog.getByTestId('variable-suggestion-outcome')
  await expect(outcomes).toHaveText([
    /Doc 1\s+2 replaced, 0 skipped/,
    /Doc 2\s+1 replaced, 0 skipped/,
    /Doc 3\s+1 replaced, 1 skipped/
  ])
  await dialog.locator('footer').getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()

  await expect(documentTabs(page)).toHaveCount(3)
  // The tabs behind keep their editor in the page.
  const editor = page.locator('.tiptap.ProseMirror[contenteditable="true"]:visible')
  const chips = editor.locator('span[data-variable]')
  const counts = [2, 1, 1]
  for (const [index, count] of counts.entries()) {
    await switchToTab(page, index)
    await expect(chips).toHaveText(Array(count).fill(company))
    await expect
      .poll(() => readFileSync(files[index], 'utf8'), { timeout: 30_000 })
      .toContain(`data-variable="${name}"`)
    // One undo for the document, then back to the chips.
    await editor.locator('p').last().click()
    await page.keyboard.press('Control+z')
    await expect(chips).toHaveCount(0)
    await expect(editor).toContainText(company)
    await page.keyboard.press('Control+y')
    await expect(chips).toHaveCount(count)
  }
  await expect.poll(savedGlobalVariables, { timeout: 30_000 }).toContain(company)

  // One edit of the variable, from the last document, changes them all.
  await page.keyboard.press('Control+End')
  await typeKeys(page, ` @${name}`)
  await variableMenu(page)
    .getByRole('button', { name: `Edit "@${name}"` })
    .click()
  await variableMenu(page).getByLabel('Value').fill(`Autre ${token}`)
  await variableMenu(page).getByRole('button', { name: 'Update and insert' }).click()
  for (const [index, count] of [2, 1, 2].entries()) {
    await switchToTab(page, index)
    await expect(chips).toHaveText(Array(count).fill(`Autre ${token}`))
  }
  await expectSavedToDisk(name)
  await expect.poll(savedGlobalVariables, { timeout: 30_000 }).toContain(`Autre ${token}`)
})

test('the inspector suggests from the folder of the document, and Cancel stops a scan', async ({
  page
}) => {
  test.slow()
  const token = uniqueToken()
  const folder = `lots-${token}`
  // Capitals, so that it reads as a company and not as a part of the sentence.
  const company = `ACME ${token.toUpperCase()} SARL`
  writeDocuments(folder, Array(30).fill(`<p>Pour ${company} ici</p>`))
  const reads: string[] = []
  let hold = true
  await page.route('**/api/ipc/invoke', async (route) => {
    const body = route.request().postData() ?? ''
    if (/"fs:readFile/.test(body) && body.includes(folder) && body.includes('index.html')) {
      reads.push(body)
      if (hold) await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    return route.fallback()
  })

  await openApp(page)
  const dialog = await suggestFromFolder(page, folder)
  await expect(dialog.getByText(/^Reading documents: \d+ of 30$/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  // The reads under way end; no other starts.
  const started = reads.length
  await page.waitForTimeout(2500)
  expect(reads.length).toBe(started)
  expect(started).toBeLessThan(30)

  // Look at an occurrence, then run it again from the inspector of its document.
  hold = false
  await page.getByText(folder, { exact: true }).first().click({ button: 'right' })
  await page.getByText('Suggest variables', { exact: true }).click()
  const row = dialog.getByTestId('variable-suggestion')
  await expect(row).toContainText('30 times in 30 documents')
  await row.getByRole('button', { name: /30 times/ }).click()
  await row.getByTitle('Show in the document').first().click()
  await expect(textEditor(page)).toContainText(company)
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString()), { timeout: 30_000 })
    .toBe(company)
  await page.getByRole('button', { name: 'Back to the list' }).click()
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  await page.getByRole('button', { name: 'Show right sidebar' }).click()
  await page.getByTitle('Variables Manager').first().click()
  // A dev server compiles the whole sidebar the first time it is shown.
  const suggest = page.getByRole('button', { name: 'Suggest variables from this folder' })
  await suggest.click({ timeout: 90_000 })
  await expect(row).toContainText('30 times in 30 documents')
  await row.getByRole('checkbox', { name: company }).check()
  await expect(dialog).toContainText('Only the last 10 keep their undo history.')
})
