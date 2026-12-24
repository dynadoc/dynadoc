/**
 * The ribbon of narrow windows (MobileRibbon.svelte, below 768 px).
 *
 * Guards dynadoc#120: its Undo and Redo buttons called commands that did not
 * exist, and its labels were dark on dark in the light theme.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import {
  createFromDashboard,
  dashboardHeading,
  expectSavedToDisk,
  newTextDocument,
  openApp,
  typeKeys,
  uniqueToken
} from './support/app'
import { enterCell, expectCellSum, selectCell, statArea, waitForSheet } from './support/sheet'

/** Narrows the window and returns the bar that replaces the desktop ribbon. */
async function narrowRibbon(page: Page): Promise<Locator> {
  await page.setViewportSize({ width: 700, height: 900 })
  const ribbon = page.locator('.mobile-ribbon').filter({ visible: true })
  await expect(ribbon).toBeVisible()
  return ribbon
}

/** Contrast of each element's text against the backgrounds painted under it. */
async function contrasts(elements: Locator): Promise<Array<{ text: string; ratio: number }>> {
  return elements.evaluateAll((nodes) => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    /** Paints the CSS colours over each other and reads the result. */
    const paint = (colors: string[]): number[] => {
      context.clearRect(0, 0, 1, 1)
      for (const color of colors) {
        context.fillStyle = color
        context.fillRect(0, 0, 1, 1)
      }
      return Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3))
    }
    const luminance = (rgb: number[]): number => {
      const [r, g, b] = rgb.map((channel) => {
        const c = channel / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    return nodes.map((node) => {
      const backgrounds: string[] = []
      for (let el: Element | null = node; el; el = el.parentElement) {
        backgrounds.unshift(getComputedStyle(el).backgroundColor)
      }
      const back = luminance(paint(backgrounds))
      const front = luminance(paint([...backgrounds, getComputedStyle(node).color]))
      const ratio = (Math.max(back, front) + 0.05) / (Math.min(back, front) + 0.05)
      return { text: node.textContent?.trim() ?? '', ratio }
    })
  })
}

test('Undo and Redo of the narrow ribbon work on the text', async ({ page }) => {
  const editor = await newTextDocument(page)
  const ribbon = await narrowRibbon(page)
  await editor.click()
  const first = `Premier ${uniqueToken()}`
  await typeKeys(page, first)
  // Saved means the typing is its own undo step (see set-content.spec.ts).
  await expectSavedToDisk(first)
  await typeKeys(page, ' second')
  await expectSavedToDisk(`${first} second`)

  await ribbon.getByRole('button', { name: 'Undo' }).click()
  await expect(editor).not.toContainText('second')
  await expect(editor).toContainText(first)
  await expect(editor).toBeFocused()

  await ribbon.getByRole('button', { name: 'Redo' }).click()
  await expect(editor).toContainText(`${first} second`)
})

test('Undo and Redo of the narrow ribbon work on a spreadsheet', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  const ribbon = await narrowRibbon(page)
  await enterCell(page, 'B2', '123')
  await expectCellSum(page, 'B2', '123')

  await ribbon.getByRole('button', { name: 'Undo' }).click()
  await selectCell(page, 'A1')
  await selectCell(page, 'B2')
  await expect(statArea(page)).not.toContainText('123')

  await ribbon.getByRole('button', { name: 'Redo' }).click()
  await selectCell(page, 'A1')
  await expectCellSum(page, 'B2', '123')
})

test('Undo and Redo leave the spreadsheet of another tab alone', async ({ page }) => {
  const tabs = page.locator('.title-bar-tabs .tablist-scroll [draggable="true"]')
  /** Reads B2 of the visible grid; coming from A1 refreshes the status area. */
  const expectB2 = async (sum: string): Promise<void> => {
    await selectCell(page, 'A1')
    await expectCellSum(page, 'B2', sum)
  }
  /** Shows a tab in the narrow window, without a click in its grid. */
  const openTab = async (index: number): Promise<Locator> => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await tabs.nth(index).click()
    await expect(tabs.nth(index)).toHaveClass(/tab-active/)
    // A grid hidden during a resize only draws again on the next one.
    const ribbon = await narrowRibbon(page)
    await waitForSheet(page)
    return ribbon
  }

  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await enterCell(page, 'B2', '111')
  await page.getByRole('button', { name: 'Home', exact: true }).first().click()
  await expect(dashboardHeading(page)).toBeVisible()
  await createFromDashboard(page, 'Spreadsheet')
  await expect(tabs).toHaveCount(2)
  await waitForSheet(page)
  await enterCell(page, 'B2', '222')
  await expectB2('222')

  let ribbon = await openTab(0)
  await ribbon.getByRole('button', { name: 'Undo' }).click()
  await selectCell(page, 'A1')
  await selectCell(page, 'B2')
  await expect(statArea(page)).not.toContainText('111')
  await openTab(1)
  await expectB2('222')

  ribbon = await openTab(0)
  await ribbon.getByRole('button', { name: 'Redo' }).click()
  await expectB2('111')
  await openTab(1)
  await expectB2('222')
})

for (const theme of ['light', 'dark'] as const) {
  test(`the narrow ribbon's labels are readable in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await newTextDocument(page)
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    const ribbon = await narrowRibbon(page)
    await ribbon.getByRole('button', { name: 'More' }).click()
    await expect(ribbon.locator('.sheet-item').first()).toBeVisible()
    await page.mouse.move(350, 200)

    const labels = ribbon.locator(
      '.mobile-ribbon-btn > span, .sheet-header > span, .close-btn, .sheet-item > span, .sheet-footer > span'
    )
    // Polled: the buttons fade between colours.
    await expect
      .poll(async () => (await contrasts(labels)).filter(({ ratio }) => ratio < 4.5))
      .toEqual([])
    expect((await contrasts(labels)).length).toBeGreaterThan(14)
  })
}
