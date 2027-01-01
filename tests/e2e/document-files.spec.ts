/**
 * The files and folders inside a document: made from the + after the tabs or from the left
 * side pane, each with its own tab, under one ribbon.
 */
import { devices, type Locator, type Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import {
  documentTabs,
  expectSavedToDisk,
  newTextDocument,
  typeKeys,
  uniqueToken
} from './support/app'

const dialog = (page: Page): Locator => page.getByRole('dialog', { name: /New file|New folder/ })
const menuItem = (page: Page, name: RegExp): Locator =>
  page.getByRole('menuitem', { name }).or(page.getByRole('button', { name }))
const shownEditor = (page: Page): Locator =>
  page.locator('.tiptap.ProseMirror[contenteditable="true"]').filter({ visible: true }).first()
const overflow = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

/** Fills the dialog and sends it. */
async function make(page: Page, kind: string, name: string): Promise<void> {
  await dialog(page).locator(`[data-kind="${kind}"]`).click()
  await dialog(page).getByLabel('Name').fill(name)
  await dialog(page).getByRole('button', { name: 'Create' }).click()
  await expect(dialog(page)).toBeHidden()
}

test.describe('on a computer', () => {
  const plus = (page: Page): Locator => page.locator('.new-button')
  const tree = (page: Page): Locator => page.getByRole('tree').filter({ visible: true }).first()

  async function add(page: Page, kind: string, name: string): Promise<void> {
    await plus(page).click()
    await menuItem(page, /New file in this document/).click()
    await make(page, kind, name)
    const made = documentTabs(page).filter({ hasText: name })
    await expect(made).toHaveClass(/tab-active/)
    // The page of the tab before it goes away last.
    if (kind === 'text') await expect(shownEditor(page)).toHaveText('')
  }

  test('each file has its tab and its content, under one ribbon', async ({ page }) => {
    await newTextDocument(page)
    const main = uniqueToken()
    const child = uniqueToken()
    await typeKeys(page, main)

    await add(page, 'text', 'Chapter One')
    await expect(documentTabs(page)).toHaveCount(2)
    await shownEditor(page).click()
    await typeKeys(page, child)
    await expect(shownEditor(page)).toHaveText(child)

    await add(page, 'sheet', 'Figures')
    await expect(page.locator('.fortune-sheet-canvas').filter({ visible: true })).toHaveCount(1)
    await add(page, 'markdown', 'notes')
    await expect(documentTabs(page)).toHaveCount(4)
    await expect(documentTabs(page).nth(3)).toContainText('notes.md')
    await expect(page.locator('.monaco-editor').filter({ visible: true }).first()).toBeVisible()

    await expect(page.locator('#title-bar')).toHaveCount(1)
    await documentTabs(page).nth(0).click()
    await expect(shownEditor(page)).toHaveText(main)
    await documentTabs(page).nth(1).click()
    await expect(shownEditor(page)).toHaveText(child)
    await expect(page.locator('.ribbon-tab-list').filter({ visible: true })).toHaveCount(1)
    await expectSavedToDisk(main)
    await expectSavedToDisk(child)
  })

  test('a name that cannot be used is refused before anything is made', async ({ page }) => {
    await newTextDocument(page)
    await add(page, 'text', 'Chapter One')
    await plus(page).click()
    await menuItem(page, /New file in this document/).click()
    const name = dialog(page).getByLabel('Name')
    const create = dialog(page).getByRole('button', { name: 'Create' })
    for (const [typed, message] of [
      ['chapter one', 'already used'],
      ['a/b', ''],
      ['', 'Type a name'],
      ['index', '']
    ]) {
      await name.fill(typed)
      await expect(create).toBeDisabled()
      await expect(dialog(page)).toContainText(message)
    }
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toBeHidden()
    await expect(documentTabs(page)).toHaveCount(2)
  })

  test('the files are renamed, moved and deleted from the list', async ({ page }) => {
    await newTextDocument(page)
    await add(page, 'text', 'Chapter One')
    await shownEditor(page).click()
    await typeKeys(page, 'kept text')
    await plus(page).click()
    await menuItem(page, /New folder in this document/).click()
    await dialog(page).getByLabel('Name').fill('Annexes')
    await dialog(page).getByRole('button', { name: 'Create' }).click()
    await plus(page).click()
    await menuItem(page, /Files of this document/).click()

    const row = (name: string): Locator => tree(page).getByRole('treeitem', { name })
    await row('Chapter One').click({ button: 'right' })
    await menuItem(page, /Rename or move/).click()
    const rename = page.getByRole('dialog', { name: 'Rename or move' })
    await rename.getByLabel('Name').fill('Opening')
    await rename.getByLabel('Folder').selectOption({ label: 'New Document › Annexes' })
    await rename.getByRole('button', { name: 'OK' }).click()
    await expect(rename).toBeHidden()
    await expect(row('Opening')).toBeVisible()
    await expect(documentTabs(page).nth(1)).toContainText('Opening')
    await expect(shownEditor(page)).toHaveText('kept text')

    await row('Annexes').click({ button: 'right' })
    await menuItem(page, /^Delete/).click()
    await expect(documentTabs(page)).toHaveCount(1)
    await expect(row('Annexes')).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo' }).filter({ visible: true }).last().click()
    await expect(row('Annexes')).toBeVisible()
  })

  test('a page made again under an old name is empty', async ({ page }) => {
    await newTextDocument(page)
    await add(page, 'text', 'Notes')
    await shownEditor(page).click()
    await typeKeys(page, 'old text')
    await expectSavedToDisk('old text')
    await plus(page).click()
    await menuItem(page, /Files of this document/).click()
    const row = tree(page).getByRole('treeitem', { name: 'Notes' })
    await row.click({ button: 'right' })
    await menuItem(page, /^Delete/).click()
    await expect(row).toHaveCount(0)
    await expect(documentTabs(page)).toHaveCount(1)
    await page
      .getByRole('button', { name: 'Close', exact: true })
      .filter({ visible: true })
      .last()
      .click()
    await expect(tree(page)).toBeHidden()

    await add(page, 'text', 'Notes')
    await expect(documentTabs(page)).toHaveCount(2)
    await expect(shownEditor(page)).toBeVisible()
    // The kept text would come a moment after the page.
    await page.waitForTimeout(1500)
    await expect(shownEditor(page)).toHaveText('')
  })
})

for (const [device, name] of [
  ['phone', 'Pixel 5'],
  ['tablet', 'iPad (gen 7)']
] as const) {
  test.describe(`on a ${device}`, () => {
    const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices[name]
    test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch })

    test('files are made, opened and found again', async ({ page }) => {
      await newTextDocument(page)
      await typeKeys(page, 'main text')
      const top = page.locator('.mobile-top-bar')
      const openNew = async (): Promise<void> => {
        if (await top.isVisible()) await top.locator('.mt-title').tap()
        else await page.locator('.new-button').tap()
      }

      await openNew()
      await menuItem(page, /New file in this document/).tap()
      const box = (await dialog(page).boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height)
      await make(page, 'text', 'Chapter One')
      await expect(shownEditor(page)).toHaveText('')
      await shownEditor(page).tap()
      await typeKeys(page, 'child text')
      await expect(shownEditor(page)).toHaveText('child text')
      expect(await overflow(page)).toBeLessThanOrEqual(0)

      await openNew()
      await menuItem(page, /Files of this document/).tap()
      await page
        .getByRole('treeitem', { name: 'New Document' })
        .filter({ visible: true })
        .first()
        .tap()
      await expect(shownEditor(page)).toHaveText('main text')
    })
  })
}
