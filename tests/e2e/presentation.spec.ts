/**
 * Presentations (Konva slides).
 *
 * Guards:
 *   - adding a slide with a layout from "New slide";
 *   - editing a placeholder: a double-click opens the slide's text editor and
 *     typing goes into the title;
 *   - variables in slides: "@" in a text box opens the @ menu, and a created
 *     variable shows its value in the slide;
 *   - a new deck keeps one file per slide in its own document folder (#149);
 *   - the slideshow opens one window on the web (#/presentation), which shows
 *     the deck, moves on the arrow keys and ends on Escape, and the presenter
 *     view mounts (#150: the windows threw on window.presentationAPI before
 *     the driver was installed, and the click opened two windows).
 *
 *   - the text typed into a slide shows in the slideshow;
 *   - Undo and Redo of the narrow ribbon act on that text (#120);
 *   - a right-click on a slide or on a text box shows its in-app menu (#148).
 *
 * Skipped, with the reason below: the .pptx export/re-import (no download
 * path on the web build against the stub).
 */
import { test, expect } from './support/fixtures'
import {
  createFromDashboard,
  createVariableFromMenu,
  openApp,
  typeKeys,
  variableMenu
} from './support/app'
import { STUB_ROOT } from './support/env'
import type { Locator, Page } from '@playwright/test'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

// Slides are laid out at 1280 x 720 and drawn scaled into their stage.
const SLIDE_WIDTH = 1280

/** Double-clicks a point given in slide pixels on a slide's stage. */
async function dblclickSlide(page: Page, stage: Locator, x: number, y: number): Promise<void> {
  await stage.scrollIntoViewIfNeeded()
  const box = await stage.boundingBox()
  if (!box) throw new Error('the slide has no box')
  const scale = box.width / SLIDE_WIDTH
  await page.mouse.dblclick(box.x + x * scale, box.y + y * scale)
}

/**
 * The slides' own text editors: every Tiptap editor but the document's (the
 * paginated one the deck lives in).
 */
function slideEditors(page: Page): Locator {
  return page.locator('.tiptap.ProseMirror:not(.rm-with-pagination)')
}

/** The slide editor a double-click just opened, once it has the focus. */
function focusedSlideEditor(page: Page): Locator {
  return page.locator('.tiptap.ProseMirror-focused:not(.rm-with-pagination)')
}

async function newDeckWithContentSlide(page: Page): Promise<Locator> {
  await openApp(page)
  await createFromDashboard(page, 'Presentation')
  const stages = page.locator('.konvajs-content')
  await expect(stages.first()).toBeVisible({ timeout: 60_000 })
  // Not every `li`: the thumbnail of "Title and content" holds a bulleted list.
  const slides = page.getByRole('complementary', { name: 'Slides' }).locator('ol > li')
  await expect(slides).toHaveCount(1)

  await page.getByTitle('New slide').click()
  await page.getByRole('menuitem', { name: 'Title and content' }).click()
  await expect(slides).toHaveCount(2)
  await expect(stages).toHaveCount(2)
  return stages.last()
}

test('add a slide with a layout, type a title and insert @client', async ({ page }) => {
  const stage = await newDeckWithContentSlide(page)

  // Title placeholder of "Title and content": x 64..1216, y 40..150.
  await dblclickSlide(page, stage, 640, 95)
  await expect(focusedSlideEditor(page)).toBeVisible()
  await typeKeys(page, 'Mon titre')
  await expect(slideEditors(page).locator('h1', { hasText: 'Mon titre' })).toHaveCount(1)

  // Body placeholder: x 64..1216, y 170..670.
  await dblclickSlide(page, stage, 640, 300)
  await expect(focusedSlideEditor(page).filter({ hasNotText: 'Mon titre' })).toBeVisible()
  await typeKeys(page, 'Client : @client')
  await expect(variableMenu(page)).toBeVisible()
  await createVariableFromMenu(page, 'ACME SARL')
  const body = slideEditors(page).filter({ hasText: 'Client :' })
  await expect(body).toHaveCount(1)
  const chip = body.locator('span[data-variable="client"]')
  await expect(chip).toHaveCount(1)
  await expect(chip).toHaveText('ACME SARL')
})

test('a new deck keeps one file per slide in its own folder (#149)', async ({ page }) => {
  const slideFiles = (): string[] =>
    (readdirSync(STUB_ROOT, { recursive: true }) as string[])
      .map((entry) => entry.split(path.sep).join('/'))
      .filter((entry) => /(^|\/)assets\/slide\/[^/]+\.json$/.test(entry))
  const before = new Set(slideFiles())
  const created = (): string[] => slideFiles().filter((file) => !before.has(file))

  await newDeckWithContentSlide(page)
  // Two slides, two files, both in the new document's folder: before #149 on
  // the web they were all one `assets/slide/slide.json` at the drive root.
  await expect.poll(() => created().length).toBe(2)
  for (const file of created()) {
    expect(file).toMatch(/^home\/[^/]+\/[^/]+\/assets\/slide\/[^/]+\.json$/)
  }
  expect(new Set(created().map((file) => file.split('/').slice(0, 3).join('/'))).size).toBe(1)
})

test('a new slide keeps its layout when the write that reserves its file is slow', async ({
  page
}) => {
  // Creating a slide writes its file twice: a placeholder that takes the name,
  // then the layout. The placeholder used not to be waited for, and the slide
  // was lost whenever it landed last.
  const reserved: string[] = []
  await page.route('**/api/ipc/invoke', async (route) => {
    // Uploads go through the same address, as form data: only JSON calls are read.
    const json = route.request().headers()['content-type']?.includes('application/json')
    const { channel, args } = json ? route.request().postDataJSON() : {}
    if (channel !== 'fs:writeFile' || args[1] !== '{}' || !/\/slide\d*\.json$/.test(args[0])) {
      return route.continue()
    }
    await new Promise((resolve) => setTimeout(resolve, 1000))
    const response = await route.fetch()
    reserved.push(args[0])
    await route.fulfill({ response })
  })
  await newDeckWithContentSlide(page)
  await expect.poll(() => reserved.length).toBe(1)
  // The file, not the screen: the slide could be drawn before it was emptied.
  const file = path.join(STUB_ROOT, reserved[0])
  expect(JSON.parse(readFileSync(file, 'utf-8')).snapshot).toBeTruthy()
  // The title and the body of "Title and content".
  await expect(slideEditors(page)).toHaveCount(2)
})

test('the slideshow opens one window, shows the slides and ends on Escape (#150)', async ({
  page,
  context
}) => {
  // A deck of two slides, left as their layouts made them.
  await newDeckWithContentSlide(page)

  const opened: Page[] = []
  context.on('page', (opener) => opened.push(opener))
  const popup = context.waitForEvent('page')
  await page.getByTitle('Present from the first slide').click()
  const show = await popup
  await expect.poll(() => show.url()).toContain('#/presentation')
  // The show draws the deck, one page per slide (before #150 the window
  // threw on mount and stayed blank; page errors there fail the test in the
  // guard).
  const deck = show.locator('.slide-show-deck').first()
  await expect(deck).toBeVisible({ timeout: 30_000 })
  await expect(deck.locator(':scope > div')).toHaveCount(2)
  // One window: the popup handle is kept, no "blocked" fallback opens a tab.
  expect(opened).toHaveLength(1)

  // The arrow keys move the show: the slide it is on is the `currentIndex`
  // the web driver shares between the windows (and keeps in localStorage).
  const shownSlide = (): Promise<number | undefined> =>
    show.evaluate(
      () =>
        JSON.parse(localStorage.getItem('dynadoc:presentation:lastPayload') || 'null')?.currentIndex
    )
  await expect.poll(shownSlide).toBe(0)
  await show.keyboard.press('ArrowRight')
  await expect.poll(shownSlide).toBe(1)
  await show.keyboard.press('ArrowLeft')
  await expect.poll(shownSlide).toBe(0)

  // The presenter view (#/presenter) mounts on the web too, with the same
  // deck; any page or console error there fails the test in the guard.
  const presenter = await context.newPage()
  await presenter.goto('/#/presenter')
  await expect(presenter.locator('.slide-show-deck').first()).toBeAttached({ timeout: 30_000 })
  await presenter.close()

  const closed = show.waitForEvent('close')
  // keydown alone: the window is gone before a keyup could reach it, and it
  // may close before the keydown call itself returns.
  await show.keyboard.down('Escape').catch((error) => {
    if (!show.isClosed()) throw error
  })
  await closed
})

test('the slideshow shows the text typed into a slide', async ({ page, context }) => {
  // Typing into a new deck's second slide is reliable since #149: before it,
  // every new slide of a web deck was written to the same slide.json.
  const stage = await newDeckWithContentSlide(page)
  // Title placeholder of "Title and content": x 64..1216, y 40..150.
  await dblclickSlide(page, stage, 640, 95)
  await expect(focusedSlideEditor(page)).toBeVisible()
  await typeKeys(page, 'Mon titre')
  await expect(slideEditors(page).locator('h1', { hasText: 'Mon titre' })).toHaveCount(1)
  const popup = context.waitForEvent('page')
  await page.getByTitle('Present from the first slide').click()
  const show = await popup
  await expect(show.locator('.slide-show-deck').first()).toBeVisible({ timeout: 30_000 })
  await show.keyboard.press('ArrowRight')
  await expect(show.getByText('Mon titre')).toBeVisible()
})

test('a right-click on a slide and on a text box shows their menus (#148)', async ({ page }) => {
  const stage = await newDeckWithContentSlide(page)
  await stage.scrollIntoViewIfNeeded()
  const box = await stage.boundingBox()
  if (!box) throw new Error('the slide has no box')
  const scale = box.width / SLIDE_WIDTH
  const menu = page.locator('.context-menu-root')

  // The margin left of the title placeholder: the slide itself.
  await page.mouse.click(box.x + 20 * scale, box.y + 95 * scale, { button: 'right' })
  await expect(menu).toHaveCount(1)
  await expect(menu.getByText('Full width', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)

  // The title placeholder (x 64..1216, y 40..150), under its line of text:
  // the text itself takes the pointer and starts editing.
  await page.mouse.click(box.x + 640 * scale, box.y + 138 * scale, { button: 'right' })
  await expect(menu).toHaveCount(1)
  await expect(menu.getByText('Bring Forward', { exact: true })).toBeVisible()
  await menu.getByText('Edit Text', { exact: true }).click()
  await expect(menu).toHaveCount(0)
  await expect(focusedSlideEditor(page)).toBeVisible()
})

test('the narrow ribbon undoes the text typed in a slide, not an earlier canvas step (#120)', async ({
  page
}) => {
  const stage = await newDeckWithContentSlide(page)
  const boxes = slideEditors(page)
  const boxCount = await boxes.count()
  await page.setViewportSize({ width: 700, height: 900 })
  const ribbon = page.locator('.mobile-ribbon').filter({ visible: true })
  await expect(ribbon).toBeVisible()

  await dblclickSlide(page, stage, 640, 95)
  await expect(focusedSlideEditor(page)).toBeVisible()
  await typeKeys(page, 'Mon titre')
  const title = boxes.locator('h1', { hasText: 'Mon titre' })
  await expect(title).toHaveCount(1)

  await ribbon.getByRole('button', { name: 'Undo' }).click()
  await expect(title).toHaveCount(0)
  // The slide keeps its boxes, and the box being typed in keeps the caret.
  await expect(boxes).toHaveCount(boxCount)
  await expect(focusedSlideEditor(page)).toBeVisible()
  await ribbon.getByRole('button', { name: 'Redo' }).click()
  await expect(title).toHaveCount(1)
})

test('Ctrl+Z in a slide undoes the slide, not the deck around it', async ({ page }) => {
  // Two slides: the deck has a step of its own to undo, the added slide.
  const stage = await newDeckWithContentSlide(page)
  // Not every `li`: the thumbnail of this layout holds a bulleted list.
  const slides = page.getByRole('complementary', { name: 'Slides' }).locator('ol > li')
  const boxes = slideEditors(page)
  await expect(boxes).not.toHaveCount(0)
  const boxCount = await boxes.count()

  // Selects the title box by its edge: a click inside would start editing.
  await stage.scrollIntoViewIfNeeded()
  const box = await stage.boundingBox()
  if (!box) throw new Error('the slide has no box')
  const scale = box.width / SLIDE_WIDTH
  await page.mouse.click(box.x + 66 * scale, box.y + 95 * scale)
  await page.keyboard.press('Delete')
  await expect(boxes).toHaveCount(boxCount - 1)

  await page.keyboard.press('Control+z')
  await expect(boxes).toHaveCount(boxCount)
  await expect(slides).toHaveCount(2)
})

test('export to .pptx and import it back', async () => {
  test.skip(
    true,
    'Not available on the web build against the stub: "Export to PowerPoint" asks the bridge ' +
      'for a save location (dialog:saveFile) and writes the file through it. The stub refuses ' +
      'dialog channels by design and the web build offers no browser download for it, so ' +
      'there is no download event to catch. The .pptx writer and reader are covered by ' +
      'tests/smoke/pptx.test.mjs.'
  )
})
