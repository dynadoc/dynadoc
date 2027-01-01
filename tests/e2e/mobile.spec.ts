/**
 * Phones and tablets: a small screen, fingers, and browsers that miss what the
 * app took for granted.
 *
 * Chrome for Android has no `SharedWorker`, and the page stayed white. Safari has no
 * `requestIdleCallback`, and Enter made no new line on an iPad. Both are taken away here,
 * as the suite runs in Chrome. What only a real Safari does is not covered.
 */
import { devices, type Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import { createFromDashboard, newTextDocument, openApp, typeKeys } from './support/app'

const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 5']
test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch })

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['SharedWorker', 'requestIdleCallback', 'cancelIdleCallback']) {
      delete (window as unknown as Record<string, unknown>)[name]
    }
  })
})

/** How far the page is wider than the screen: what is there cannot be reached. */
const overflow = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

test('a phone opens the app, and a text takes lines and lists', async ({ page }) => {
  const editor = await newTextDocument(page)
  await expect(page.locator('html')).toHaveAttribute('data-device', 'phone')
  expect(await overflow(page)).toBeLessThanOrEqual(0)

  await editor.tap()
  await typeKeys(page, 'One')
  await page.keyboard.press('Enter')
  await typeKeys(page, 'Two')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await typeKeys(page, 'Four')
  const lines = editor.locator(':scope > p')
  await expect(lines.nth(0)).toHaveText('One')
  await expect(lines.nth(1)).toHaveText('Two')
  await expect(lines.nth(2)).toHaveText('')
  await expect(lines.nth(3)).toHaveText('Four')

  const bar = page.locator('.mobile-ribbon')
  await bar.getByRole('button', { name: 'Bullets' }).tap()
  await expect(editor.locator('ul li')).toContainText('Four')
  await page.keyboard.press('Enter')
  await typeKeys(page, 'Five')
  await expect(editor.locator('ul li')).toHaveCount(2)
})

test('the tools of a phone have the whole ribbon, and work on the text', async ({ page }) => {
  const editor = await newTextDocument(page)
  await editor.tap()
  await typeKeys(page, 'Word')
  await page.keyboard.press('ControlOrMeta+a')

  const bar = page.locator('.mobile-ribbon')
  const tools = bar.getByRole('button', { name: 'Tools' })
  await tools.tap()
  await expect(bar.locator('.ribbon-tab-list > button').filter({ hasText: 'Insert' })).toBeVisible()
  await expect(
    bar.locator('.ribbon-tab-list > button').filter({ hasText: 'Review' })
  ).toBeAttached()
  // The tools are in the place of the keyboard.
  await expect(editor).toHaveAttribute('inputmode', 'none')
  const bold = bar.locator('.mobile-ribbon-bar').getByRole('button', { name: 'Bold' })
  await bold.tap()
  await expect(editor.getByText('Word')).toHaveCSS('font-weight', '700')
  await expect(bold).toHaveAttribute('aria-pressed', 'true')

  await tools.tap()
  await expect(bar.locator('.ribbon-tab-list > button')).toHaveCount(0)
  await expect(editor).not.toHaveAttribute('inputmode', 'none')
})

test('the File menu, the side bars and the documents of a phone open and close', async ({
  page
}) => {
  await newTextDocument(page)
  const top = page.locator('.mobile-top-bar')

  await top.getByRole('button', { name: 'File' }).tap()
  const file = page.locator('.file-backstage')
  await expect(file).toBeVisible()
  const box = await file.boundingBox()
  expect(Math.round(box!.width)).toBe(page.viewportSize()!.width)
  await file.getByRole('button', { name: 'Close' }).first().tap()
  await expect(file).toBeHidden()

  await top.getByRole('button', { name: 'Left Sidebar' }).tap()
  await expect(page.locator('[data-overlay="left"]')).toBeVisible()
  await page
    .locator('.drawer-back')
    .tap({ position: { x: page.viewportSize()!.width - 8, y: 300 } })
  await expect(page.locator('[data-overlay="left"]')).toBeHidden()

  await top.getByRole('button', { name: /New Document/ }).tap()
  await expect(page.getByRole('dialog')).toContainText('New Document')
})

test('sheets and slides fit a phone', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await expect(page.locator('.fortune-sheet-canvas').first()).toBeVisible({ timeout: 30_000 })
  expect(await overflow(page)).toBeLessThanOrEqual(0)

  await page.locator('.mobile-top-bar').getByRole('button', { name: 'Home' }).tap()
  await createFromDashboard(page, 'Presentation')
  const slide = page.locator('.slide-canvas').first()
  await expect(slide).toBeVisible()
  await expect
    .poll(async () => {
      const box = await slide.boundingBox()
      return Boolean(box && box.x >= 0 && box.x + box.width <= page.viewportSize()!.width)
    })
    .toBe(true)
  // One slide is one page, without a blank one after it.
  await expect(page.locator('.tiptap.rm-with-pagination .rm-page-break')).toHaveCount(1)
})

test('a tablet types lines, and has the whole ribbon', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  const editor = await newTextDocument(page)
  await expect(page.locator('html')).toHaveAttribute('data-device', 'tablet')
  expect(await overflow(page)).toBeLessThanOrEqual(0)
  await editor.tap()
  await typeKeys(page, 'One')
  await page.keyboard.press('Enter')
  await typeKeys(page, 'Two')
  await expect(editor.locator(':scope > p').nth(1)).toHaveText('Two')
  await expect(
    page.locator('.ribbon-tab-list > button').filter({ hasText: 'Insert' }).first()
  ).toBeVisible()
})
