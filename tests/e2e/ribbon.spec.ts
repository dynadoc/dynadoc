/**
 * The ribbon and its menus.
 *
 * Guards:
 *   - every tab has the same height, so the text does not move between them;
 *   - what does not fit is behind an arrow, not hidden;
 *   - the color menu: a theme color, a custom one, and "Automatic", which used
 *     to make the text transparent;
 *   - the font menu: search, choice by the keyboard, and the focus back in the
 *     text;
 *   - the bar above a selection: it used to take the keyboard with it;
 *   - table styles show on the page, and the tab shows those of the table.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import { createFromDashboard, newTextDocument, openApp, typeKeys } from './support/app'
import { waitForSheet } from './support/sheet'

const ribbon = (page: Page): Locator => page.locator('.theme-ribbon-system')

async function openTab(page: Page, name: string): Promise<void> {
  await ribbon(page).locator('nav').getByText(name, { exact: true }).click()
}

/** The menu of the font color, in the Home tab. */
async function openTextColors(page: Page): Promise<Locator> {
  await ribbon(page).locator('.ribbon-body-wrapper .rb-split:has(.rb-bar) .rb-more').nth(1).click()
  const picker = page.locator('[data-role=color-picker]')
  await expect(picker).toBeVisible()
  return picker
}

async function typeAndSelect(page: Page): Promise<Locator> {
  const editor = await newTextDocument(page)
  await typeKeys(page, 'Hello world')
  await page.keyboard.press('ControlOrMeta+a')
  return editor.locator('p', { hasText: 'Hello world' })
}

test('the tabs have one height, and arrows reach what does not fit', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 })
  await newTextDocument(page)
  const body = ribbon(page).locator('.ribbon-body-wrapper')
  const heights = new Set<number>()
  for (const name of ['Home', 'Insert', 'Layout', 'References', 'Form', 'Review', 'View']) {
    await openTab(page, name)
    await expect(body.locator('.rb-tool').first()).toBeVisible()
    heights.add(await body.evaluate((el) => Math.round(el.getBoundingClientRect().height)))
  }
  expect([...heights]).toHaveLength(1)

  await openTab(page, 'References')
  const last = body.locator('.rb-group').last()
  await expect(last).not.toBeInViewport()
  const more = page.getByRole('button', { name: 'More tools' })
  await expect(async () => {
    if (await more.isVisible()) await more.click({ timeout: 1000 })
    await expect(last).toBeInViewport({ ratio: 0.9, timeout: 1000 })
  }).toPass()
})

test('a spreadsheet has more tabs, on one line as well', async ({ page }) => {
  await page.setViewportSize({ width: 1900, height: 800 })
  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  const nav = ribbon(page).locator('nav')
  await expect(nav.getByText('Add-ins', { exact: true })).toBeVisible()
  // Its tools are there before a cell is clicked.
  await expect(ribbon(page).getByTitle(/^Percent Style —/)).toBeVisible()
  const height = async (): Promise<number | undefined> => (await nav.boundingBox())?.height
  const wide = await height()
  await page.setViewportSize({ width: 1000, height: 800 })
  await expect.poll(async () => (await nav.boundingBox())?.width).toBeLessThan(1001)
  expect(await height()).toBe(wide)
})

test('the color menu gives a color, a custom one, and takes it away', async ({ page }) => {
  const text = await typeAndSelect(page)
  const color = (): Promise<string> =>
    text.evaluate((el) => getComputedStyle(el.querySelector('span') ?? el).color)
  const before = await color()

  let picker = await openTextColors(page)
  await expect(picker.getByRole('button', { name: /#/ })).toHaveCount(70)
  await picker.getByRole('button', { name: /#4874CB/i }).click()
  await expect(picker).toHaveCount(0)
  await expect.poll(color).toBe('rgb(72, 116, 203)')

  picker = await openTextColors(page)
  await picker.getByText('More colors...').click()
  await picker.getByRole('tab', { name: 'Custom' }).click()
  await picker.locator('.hex input').fill('#123456')
  await picker.locator('.hex input').press('Tab')
  await picker.getByRole('button', { name: 'OK' }).click()
  await expect.poll(color).toBe('rgb(18, 52, 86)')

  picker = await openTextColors(page)
  await picker.getByText('Automatic').click()
  await expect.poll(color).toBe(before)

  picker = await openTextColors(page)
  await page.keyboard.press('Escape')
  await expect(picker).toHaveCount(0)
  await expect(page.locator('.tiptap.ProseMirror').first()).toBeFocused()
})

test('a font is found by its name and set with the keyboard', async ({ page }) => {
  const text = await typeAndSelect(page)
  const box = ribbon(page).locator('.theme-font-toolbar .font input').first()
  await box.click()
  const rows = page.locator('.fonts .menu-row')
  await expect(rows.first()).toBeVisible()
  // Whatever this computer has: the last one drawn is not the current one.
  const font = (await rows.last().innerText()).trim()
  await page.keyboard.type(font)
  await expect(rows.first()).toHaveText(font)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(rows).toHaveCount(0)
  await expect
    .poll(() => text.evaluate((el) => getComputedStyle(el.querySelector('span') ?? el).fontFamily))
    .toContain(font)

  // Left without a choice, the text has the keyboard again.
  await box.click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.tiptap.ProseMirror').first()).toBeFocused()
})

test('a table style shows on the page and in the tab', async ({ page }) => {
  const editor = await newTextDocument(page)
  await editor.evaluate((element) => {
    const { editor } = element as HTMLElement & { editor: import('@tiptap/core').Editor }
    ;(editor.chain().focus() as unknown as { insertTable(o: object): { run(): void } })
      .insertTable({ rows: 3, cols: 2, withHeaderRow: false })
      .run()
  })
  const first = editor.locator('table td').first()
  await openTab(page, 'Table style')
  await ribbon(page).getByRole('button', { name: 'Blue' }).click()
  await expect(first).toHaveCSS('border-top-color', 'rgb(96, 165, 250)')

  const option = ribbon(page).getByRole('checkbox', { name: 'First Row' })
  await expect(option).not.toBeChecked()
  await option.check()
  await expect(first).toHaveCSS('background-color', 'rgb(96, 165, 250)')
  await option.uncheck()
  await expect(first).not.toHaveCSS('background-color', 'rgb(96, 165, 250)')

  const saved = await editor.evaluate((element) =>
    (element as HTMLElement & { editor: import('@tiptap/core').Editor }).editor.getHTML()
  )
  expect(saved).toContain('data-style-preset="blue"')
})

test('the bar above a selection goes away and leaves the keyboard to the text', async ({
  page
}) => {
  const text = await typeAndSelect(page)
  const bar = page.locator('[data-role=bubble-menu]')
  await expect(bar).toBeVisible()
  await page.mouse.move(700, 300)
  await page.mouse.move(700, 850, { steps: 5 })
  await expect(bar).toHaveCSS('opacity', '0')
  await page.keyboard.type('Other text')
  await expect(text).toHaveCount(0)
  await expect(page.locator('.tiptap.ProseMirror').first()).toContainText('Other text')
})
