/**
 * Headers and footers: a double-click on the top or the bottom of a page opens
 * one, with its own tab. Text, shapes that are dragged anywhere, a different first
 * page, odd and even pages, sections, undo and a reload.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import { expectSavedToDisk, newTextDocument, textEditor } from './support/app'

type Edge = 'header' | 'footer'

const live = (page: Page): Locator => page.locator('[data-role="header-footer-editor"]')
const ribbon = (page: Page): Locator => page.locator('.ribbon-body-wrapper')

/** The text of the header or footer of each page. */
const shown = (page: Page, edge: Edge): Promise<string[]> =>
  textEditor(page).evaluate((editor, edge) => {
    // The header after the last page is not displayed.
    return [...editor.querySelectorAll<HTMLElement>(`.rm-page-${edge}`)]
      .filter((host) => host.offsetHeight)
      .map((host) => ({
        top: host.getBoundingClientRect().top,
        text: host.querySelector('.edge-text')?.textContent ?? ''
      }))
      .sort((a, b) => a.top - b.top)
      .map(({ text }) => text)
  }, edge)

const expectShown = (page: Page, edge: Edge, wanted: string[]): Promise<void> =>
  expect.poll(() => shown(page, edge)).toEqual(wanted)

async function threePages(page: Page): Promise<void> {
  const editor = await newTextDocument(page)
  await editor.evaluate((element) => {
    const data = new DataTransfer()
    data.setData('text/html', Array.from({ length: 96 }, (_, i) => `<p>line${i}</p>`).join(''))
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  })
  await expect.poll(() => page.locator('.rm-page-break').count()).toBe(3)
}

/** Double-clicks in the margin of a page, as the text of the page reaches under it. */
async function open(page: Page, edge: Edge, at = 0): Promise<void> {
  const host =
    edge === 'header' && at === 0
      ? page.locator('.rm-first-page-header')
      : page.locator(`.rm-page-break .rm-page-${edge}`).nth(edge === 'header' ? at - 1 : at)
  await host.scrollIntoViewIfNeeded()
  const box = (await host.boundingBox())!
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
  await expect(live(page)).toBeVisible()
  await expect(live(page).locator('.text .ProseMirror')).toBeFocused()
}

const tool = (page: Page, name: string): Promise<void> =>
  ribbon(page).getByText(name, { exact: true }).click()

const objects = (page: Page): Promise<Record<string, number>[]> =>
  live(page)
    .locator('.edge-object')
    .evaluateAll((boxes) =>
      (boxes as HTMLElement[]).map(({ style }) => ({
        x: parseFloat(style.left),
        y: parseFloat(style.top),
        width: parseFloat(style.width),
        height: parseFloat(style.height)
      }))
    )

test('a header is written on the page, with the text tools, undone and kept', async ({ page }) => {
  await threePages(page)
  await open(page, 'header')
  await expect(page.getByText('Header & Footer', { exact: true })).toBeVisible()
  await page.keyboard.type('My report')
  await expectShown(page, 'header', ['My report', 'My report', 'My report'])

  // The tools of the Home tab work on it.
  await page.waitForTimeout(600)
  await page.keyboard.press('ControlOrMeta+a')
  await page.getByText('Home', { exact: true }).first().click()
  await ribbon(page).locator('button[title^="Align Center"]').click()
  const line = textEditor(page).locator('.rm-page-break .edge-text p').first()
  await expect(line).toHaveCSS('text-align', 'center')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(line).not.toHaveCSS('text-align', 'center')
  await expectShown(page, 'header', ['My report', 'My report', 'My report'])

  // The footer, with the number of each page.
  await page.getByText('Header & Footer', { exact: true }).click()
  await tool(page, 'Switch Header and Footer')
  await expect(live(page).getByText('Footer', { exact: true })).toBeVisible()
  await tool(page, 'AutoText')
  await page.getByText('Page X of Y', { exact: true }).click()
  await expectShown(page, 'footer', ['Page 1 of 3', 'Page 2 of 3', 'Page 3 of 3'])

  // A click in the text ends it, and the tab goes.
  await textEditor(page).getByText('line30', { exact: true }).click()
  await expect(live(page)).toHaveCount(0)
  await expect(page.getByText('Header & Footer', { exact: true })).toHaveCount(0)

  await expectSavedToDisk('line95')
  await page.reload()
  await expect(textEditor(page)).toContainText('line95')
  await expectShown(page, 'header', ['My report', 'My report', 'My report'])
  await expectShown(page, 'footer', ['Page 1 of 3', 'Page 2 of 3', 'Page 3 of 3'])
})

test('a shape is added, dragged over the page, resized, written in and removed', async ({
  page
}) => {
  await threePages(page)
  await open(page, 'header')
  await tool(page, 'Shapes')
  await page.getByRole('button', { name: 'Ellipse' }).click()
  const shape = live(page).locator('.edge-object')
  await expect(shape).toHaveCount(1)
  const [start] = await objects(page)

  // Alt: it does not stick to the lines of the page.
  let box = (await shape.boundingBox())!
  await page.keyboard.down('Alt')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2 + 160, { steps: 5 })
  await page.mouse.up()
  await page.keyboard.up('Alt')
  const moved = { ...start, x: start.x + 90, y: start.y + 160 }
  await expect.poll(() => objects(page)).toEqual([moved])
  // It is there on every page.
  await expect(textEditor(page).locator('.edge-object')).toHaveCount(3)

  box = (await live(page).locator('[data-handle="1,1"]').boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 20, { steps: 5 })
  await page.mouse.up()
  const resized = { ...moved, width: moved.width + 30, height: moved.height + 20 }
  await expect.poll(() => objects(page)).toEqual([resized])

  await page.keyboard.press('ArrowLeft')
  await expect.poll(() => objects(page)).toEqual([{ ...resized, x: resized.x - 1 }])
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => objects(page)).toEqual([resized])
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => objects(page)).toEqual([moved])

  await shape.dblclick()
  await page.keyboard.type('Draft')
  await expect(textEditor(page).locator('.edge-words').first()).toHaveText('Draft')

  // Escape: out of the text, then out of the shape, then out of the header.
  await page.keyboard.press('Escape')
  await expect(shape).toHaveClass(/is-selected/)
  await page.keyboard.press('Escape')
  await expect(shape).not.toHaveClass(/is-selected/)
  await page.keyboard.press('Escape')
  await expect(live(page)).toHaveCount(0)

  await open(page, 'header')
  await shape.click()
  await page.keyboard.press('Delete')
  await expect(textEditor(page).locator('.edge-object')).toHaveCount(0)
})

test('the first page, even pages and a section have their own', async ({ page }) => {
  await threePages(page)
  await textEditor(page).getByText('line50', { exact: true }).click()
  await page.keyboard.press('End')
  await page.getByText('Insert', { exact: true }).first().click()
  await tool(page, 'Breaks')
  await page.getByText('Section Break', { exact: true }).click()
  await expect.poll(() => page.locator('.rm-page-break').count()).toBe(4)

  await open(page, 'header')
  await page.keyboard.type('all')
  await expectShown(page, 'header', ['all', 'all', 'all', 'all'])

  // The section after the break is linked, until it is not.
  await open(page, 'header', 2)
  await expect(live(page).getByText('Same as Previous')).toBeVisible()
  await ribbon(page).getByLabel('Link to Previous').uncheck()
  await expect(live(page).getByText('Same as Previous')).toHaveCount(0)
  await live(page).locator('.text .ProseMirror').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' two')
  await expectShown(page, 'header', ['all', 'all', 'all two', 'all two'])

  await ribbon(page).getByLabel('Different First Page').check()
  await expectShown(page, 'header', ['', 'all', '', 'all two'])
  await ribbon(page).getByLabel('Different First Page').uncheck()
  await ribbon(page).getByLabel('Different Odd & Even Pages').check()
  await expectShown(page, 'header', ['all', '', 'all two', ''])
  await ribbon(page).getByLabel('Different Odd & Even Pages').uncheck()
  await expectShown(page, 'header', ['all', 'all', 'all two', 'all two'])

  await tool(page, 'Header')
  await page.getByText('Remove Header', { exact: true }).click()
  await expectShown(page, 'header', ['', '', '', ''])
  await expect(live(page)).toHaveCount(0)
})

test('a high header pushes the text, and the page keeps its height', async ({ page }) => {
  await threePages(page)
  const tops = (): Promise<number[]> =>
    textEditor(page)
      .locator('.rm-page-break > .breaker .rm-page-footer')
      .evaluateAll((footers) => footers.map((footer) => footer.getBoundingClientRect().bottom))
  const heights = async (): Promise<number[]> => {
    const all = await tops()
    return all.slice(1).map((top, i) => Math.round(top - all[i]))
  }
  const before = await heights()

  await open(page, 'header', 1)
  await ribbon(page).getByLabel('Different First Page').check()
  await live(page).locator('.text .ProseMirror').click()
  for (const line of ['one', 'two', 'three', 'four']) {
    await page.keyboard.type(line)
    await page.keyboard.press('Enter')
  }
  await expectShown(page, 'header', ['', 'onetwothreefour', 'onetwothreefour'])
  await expect.poll(heights).toEqual(before)
  const header = page.locator('.rm-page-break .rm-page-header').first()
  await expect.poll(async () => (await header.boundingBox())!.height).toBeGreaterThan(100)
})
