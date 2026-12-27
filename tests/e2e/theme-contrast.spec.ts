/**
 * Fields and cards follow the theme: their text stays readable on them.
 *
 * Guards the light theme after the move to the design tokens (#225): the text
 * took the theme's colour while the background stayed dark.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import { createFromDashboard, newTextDocument, openApp } from './support/app'
import { contrasts } from './support/contrast'

/** Every element of `elements` (at least `count`) has 4.5:1 contrast. */
async function expectReadable(elements: Locator, count: number): Promise<void> {
  await expect(elements.nth(count - 1)).toBeVisible()
  // Polled: some of them fade between colours.
  await expect
    .poll(async () => (await contrasts(elements)).filter(({ ratio }) => ratio < 4.5))
    .toEqual([])
}

async function openRibbonTab(page: Page, name: string): Promise<void> {
  await page.locator('.theme-ribbon-system').getByText(name, { exact: true }).first().click()
}

for (const theme of ['light', 'dark'] as const) {
  test(`the page margins are readable in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await newTextDocument(page)
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await openRibbonTab(page, 'Layout')
    await expectReadable(page.locator('.editor-margins-row input'), 4)
  })

  test(`slide timings, notes and comments are readable in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await openApp(page)
    await createFromDashboard(page, 'Presentation')
    await expect(page.locator('.konvajs-content').first()).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)

    await openRibbonTab(page, 'Transitions')
    await expectReadable(page.locator('.editor-timing input[type="number"]'), 1)
    await openRibbonTab(page, 'Animations')
    await expectReadable(page.locator('.editor-timing input[type="number"]'), 1)

    await page.locator('.notes-toggle').click()
    const panel = page.locator('.slide-notes-panel')
    await expectReadable(panel.locator('.notes-input, .notes-tabs button'), 3)

    await panel.getByRole('button', { name: /^Comments/ }).click()
    await panel.locator('.comment-input').fill('Revoir ce titre')
    await panel.getByRole('button', { name: 'Add Comment' }).click()
    await expectReadable(
      panel.locator('.notes-tabs button, .comment-meta span, .comment-body, .comment-input'),
      6
    )
    await panel.getByRole('button', { name: 'Edit', exact: true }).click()
    await expectReadable(panel.locator('.comment-edit'), 1)
  })
}
