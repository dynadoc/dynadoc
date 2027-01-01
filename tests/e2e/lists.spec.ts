/**
 * Lists: bullets, numbers, and lists in lists.
 *
 * Guards what used to go wrong below the first level:
 *   - Tab and Shift+Tab, and the indent buttons, which did nothing;
 *   - "Restart Numbering", "Continue Numbering" and a value of one's own, which
 *     changed another list or no list;
 *   - the library of the ribbon and of the bar above a selection: one level
 *     changes, the others stay;
 *   - the look of a list after a reload.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import { expectSavedToDisk, newTextDocument, textEditor } from './support/app'

/** Every item with a number of its own, as "  a) Text", with two spaces for each level. */
const items = (page: Page): Promise<string[]> =>
  textEditor(page).evaluate((editor) =>
    [...editor.querySelectorAll('.ms-office-li:not(.is-carrier)')].map((item) => {
      let level = -1
      for (let el = item.parentElement; el && el !== editor; el = el.parentElement) {
        if (el.matches('ol, ul')) level++
      }
      const label = item.querySelector(':scope > .li-marker')?.textContent
      const text = item.querySelector(':scope > .li-content > p')?.textContent
      return `${'  '.repeat(level)}${label} ${text}`
    })
  )

const expectItems = (page: Page, wanted: string[]): Promise<void> =>
  expect.poll(() => items(page)).toEqual(wanted)

const line = (page: Page, text: string): Locator =>
  textEditor(page)
    .locator('p')
    .filter({ hasText: new RegExp(`^${text}$`) })

/** Puts the cursor in a line. The editor reads a click a moment after it. */
async function goTo(page: Page, text: string, button: 'left' | 'right' = 'left'): Promise<void> {
  await line(page, text).click({ button })
  await page.waitForTimeout(100)
}

async function rightClick(page: Page, text: string, action: string): Promise<void> {
  await goTo(page, text, 'right')
  await page.getByText(action, { exact: true }).click()
}

const arrow = (page: Page, name: string): Locator =>
  page.locator(`.ribbon-body-wrapper .rb-more[title^="${name}"]`)
const gallery = (page: Page): Locator => page.locator('[data-role="list-gallery"]')
const button = (page: Page, name: string): Locator =>
  page.locator(`.ribbon-body-wrapper button[title^="${name}"]`)

async function typeDeepList(page: Page): Promise<void> {
  await newTextDocument(page)
  const { keyboard } = page
  await keyboard.type('1. One')
  const rest: [string, ...string[]][] = [
    ['Two', 'Tab'],
    ['Three', 'Tab'],
    ['Four'],
    ['Five'],
    ['Deep', 'Tab'],
    ['Back', 'Shift+Tab', 'Shift+Tab'],
    ['Again', 'Tab'],
    ['More'],
    ['Last', 'Shift+Tab', 'Shift+Tab']
  ]
  for (const [text, ...keys] of rest) {
    await keyboard.press('Enter')
    for (const key of keys) await keyboard.press(key)
    await keyboard.type(text)
  }
  await expectItems(page, DEEP)
}
const DEEP = [
  '1. One',
  '  a) Two',
  '    i. Three',
  '    ii. Four',
  '    iii. Five',
  '      1. Deep',
  '  b) Back',
  '    i. Again',
  '    ii. More',
  '2. Last'
]
/** `DEEP` with other lines, by their place. */
const deepWith = (changes: Record<number, string>): string[] =>
  DEEP.map((text, i) => changes[i] ?? text)

test('numbers of a third level restart, take a value, and go on', async ({ page }) => {
  await typeDeepList(page)

  await rightClick(page, 'Four', 'Restart Numbering')
  await expectItems(page, deepWith({ 3: '    i. Four', 4: '    ii. Five' }))

  await rightClick(page, 'Five', 'Set Numbering Value...')
  const dialog = page.getByRole('dialog', { name: 'Set Numbering Value' })
  await dialog.getByRole('spinbutton').fill('7')
  await expect(dialog).toContainText('vii')
  await dialog.getByRole('button', { name: 'OK' }).click()
  await expect(dialog).toBeHidden()
  await expectItems(page, deepWith({ 3: '    i. Four', 4: '    vii. Five' }))

  await rightClick(page, 'Again', 'Continue Numbering')
  const changed = deepWith({
    3: '    i. Four',
    4: '    vii. Five',
    7: '    viii. Again',
    8: '    ix. More'
  })
  await expectItems(page, changed)

  await expectSavedToDisk('data-list-continues')
  await page.reload()
  await expect(line(page, 'Deep')).toBeVisible({ timeout: 60_000 })
  await expectItems(page, changed)
})

test('the indent buttons and the level menu move one item', async ({ page }) => {
  await typeDeepList(page)
  await goTo(page, 'Five')
  await button(page, 'Indent Decrease').click()
  await expectItems(page, [
    ...DEEP.slice(0, 4),
    '  b) Five',
    // As in Word: only the item of the cursor moves.
    '      1. Deep',
    '  c) Back',
    ...DEEP.slice(7)
  ])
  await button(page, 'Indent Increase').click()
  await expectItems(page, DEEP)

  await arrow(page, 'Numbering').click()
  await gallery(page).getByText('Change List Level').hover()
  await page.getByText('Level 1', { exact: true }).click()
  await expect.poll(async () => (await items(page))[4]).toBe('2. Five')
})

test('a style changes one level, and a multilevel list all of them', async ({ page }) => {
  await typeDeepList(page)
  await line(page, 'Again').dblclick()
  const numbers = page.locator('[data-role="bubble-menu"] .rb-more[title^="Numbering"]')
  // The bar is placed first, then shown. A scroll before that closes it.
  await expect(numbers).toBeVisible()
  await page.waitForTimeout(500)
  await numbers.click()
  await gallery(page).getByRole('option', { name: 'A. B. C.', exact: true }).click()
  await expect
    .poll(async () => (await items(page)).slice(6, 9))
    .toEqual(['  b) Back', '    A. Again', '    B. More'])

  await goTo(page, 'Four')
  await arrow(page, 'Multilevel').click()
  await gallery(page).getByRole('option', { name: '1. 1.1. 1.1.1.' }).first().click()
  await expectItems(page, [
    '1. One',
    '  1.1. Two',
    '    1.1.1. Three',
    '    1.1.2. Four',
    '    1.1.3. Five',
    '      1.1.3.1. Deep',
    '  1.2. Back',
    '    1.2.1. Again',
    '    1.2.2. More',
    '2. Last'
  ])
})

test('the dialog customizes a level, and Escape goes back one step', async ({ page }) => {
  await typeDeepList(page)
  await goTo(page, 'Four')
  await arrow(page, 'Numbering').click()
  await gallery(page).getByText('More Numbering...').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Customize...' }).click()
  await expect(dialog).toHaveAccessibleName('Customize Numbered List')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveAccessibleName('Bullets and Numbering')

  await dialog.getByRole('button', { name: 'Customize...' }).click()
  await dialog.getByLabel('Number style').selectOption('decimal')
  await dialog.getByLabel('Number format').fill('(③)')
  await dialog.getByRole('button', { name: 'OK' }).click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(async () => (await items(page)).slice(2, 5))
    .toEqual(['    (1) Three', '    (2) Four', '    (3) Five'])
})

test('a list goes on over a page break', async ({ page }) => {
  const editor = await newTextDocument(page)
  await editor.evaluate((element) => {
    const lines = Array.from({ length: 60 }, (_, i) => `<li><p>Item ${i + 1}</p></li>`).join('')
    const data = new DataTransfer()
    data.setData('text/html', `<ol>${lines}</ol>`)
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  })
  await expect.poll(async () => (await items(page)).at(-1)).toBe('60. Item 60')
  await expect.poll(() => page.locator('.rm-page-break').count()).toBeGreaterThan(1)

  // The item at the break used to be one letter wide, at the end of the page.
  const places = (): Promise<string[]> =>
    editor.evaluate((element) => {
      const seen = [...element.querySelectorAll('.li-content > p')].map((line) => {
        const text = document.createRange()
        text.selectNodeContents(line)
        const { left, height } = text.getBoundingClientRect()
        return `${Math.round(left)} ${Math.round(height)}`
      })
      return [...new Set(seen)]
    })
  await expect.poll(async () => (await places()).length).toBe(1)
})
