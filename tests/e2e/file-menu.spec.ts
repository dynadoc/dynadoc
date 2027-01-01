/**
 * The File menu on the web: its pages, the keys, and files that are made and
 * opened. A browser has no save dialog: an export is a download. It used to be
 * written on the drive, and never reached the person.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { Download, Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import {
  documentTabs,
  expectSavedToDisk,
  newTextDocument,
  openApp,
  textEditor,
  uniqueToken
} from './support/app'
import { STUB_ROOT } from './support/env'

const menu = (page: Page): Locator => page.getByRole('dialog', { name: 'File', exact: true })

async function openMenu(page: Page, entry?: string): Promise<Locator> {
  await page.getByRole('button', { name: 'File', exact: true }).first().click()
  const file = menu(page)
  await expect(file).toBeVisible()
  if (entry) await file.getByRole('navigation').getByRole('button', { name: entry }).click()
  return file
}

/** Saves a card of a page as a file and returns it with what it holds. */
async function download(page: Page, action: () => Promise<void>): Promise<[Download, string]> {
  const waiting = page.waitForEvent('download')
  await action()
  const file = await waiting
  return [file, readFileSync(await file.path(), 'utf8')]
}

test('the keyboard goes through the menu and comes back to the text', async ({ page }) => {
  const editor = await newTextDocument(page)
  await page.keyboard.type('Before ')
  const file = await openMenu(page)
  await expect(file.locator('nav [aria-current="page"]')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(file.getByRole('heading', { name: 'New document' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(file).toBeHidden()
  await editor.click()
  await page.keyboard.press('End')
  await page.keyboard.type('after')
  await expect(editor).toContainText('Before after')
})

test('a document is saved, and exported as text and as Markdown', async ({ page }) => {
  const token = uniqueToken()
  await newTextDocument(page)
  await page.keyboard.type(`Report ${token}`)
  await page.keyboard.press('ControlOrMeta+s')
  await expectSavedToDisk(token)

  const file = await openMenu(page, 'Export')
  const [markdown, written] = await download(page, () =>
    file.locator('.file-card').filter({ hasText: 'Markdown' }).click()
  )
  expect(markdown.suggestedFilename()).toMatch(/\.md$/)
  expect(written.trim()).toBe(`Report ${token}`)

  await textEditor(page).click()
  await page.keyboard.press('ControlOrMeta+a')
  await openMenu(page, 'Export')
  const [text, plain] = await download(page, () =>
    file
      .getByRole('group', { name: 'Only the selection' })
      .getByRole('button', { name: 'Plain Text' })
      .click()
  )
  expect(text.suggestedFilename()).toMatch(/\.txt$/)
  expect(plain.trim()).toBe(`Report ${token}`)
})

test('a file of the computer is opened with Ctrl+O', async ({ page }) => {
  // The bridge's part of an upload, which the stub does not have.
  await page.route('**/fs/upload?**', async (route) => {
    const remote = new URL(route.request().url()).searchParams.get('path') || ''
    const onDrive = path.join(STUB_ROOT, remote)
    mkdirSync(path.dirname(onDrive), { recursive: true })
    writeFileSync(onDrive, route.request().postDataBuffer() ?? '')
    await route.fulfill({ json: { path: remote } })
  })
  await openApp(page)
  const token = uniqueToken()
  const choosing = page.waitForEvent('filechooser')
  await page.keyboard.press('ControlOrMeta+o')
  await (
    await choosing
  ).setFiles({
    name: 'notes.html',
    mimeType: 'text/html',
    buffer: Buffer.from(`<h1>Notes ${token}</h1><p>Second line</p>`)
  })
  // A page of another program is shown as what it is: code.
  await expect(page.locator('.code-editor-core')).toContainText(token, { timeout: 60_000 })
  await expect(documentTabs(page)).toHaveCount(1)
})

test('tables are downloaded as CSV', async ({ page }) => {
  const editor = await newTextDocument(page)
  await editor.evaluate((element) =>
    (element as any).editor.commands.setContent(
      '<table><tbody><tr><td><p>Tea</p></td><td><p>3</p></td></tr></tbody></table>'
    )
  )
  const file = await openMenu(page, 'Export')
  const [csv, written] = await download(page, () =>
    file.getByRole('group', { name: 'Every table' }).getByRole('button', { name: 'CSV' }).click()
  )
  expect(csv.suggestedFilename()).toMatch(/\.csv$/)
  expect(written).toMatch(/^\uFEFF"?Tea"?,"?3"?/)
})
