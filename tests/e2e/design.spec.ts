/**
 * The Design canvas (CanvasKit), in a browser without WebGL.
 *
 * This file runs in the `chromium-no-webgl` project only (see
 * playwright.config.ts): Chromium is launched with --disable-webgl,
 * --disable-webgl2 and --disable-gpu.
 *
 * Guards:
 *   - #101: WebGL was the only drawing surface, and its exception left the
 *     canvas blank. Without WebGL the canvas must fall back to CanvasKit's
 *     software surface and draw;
 *   - #99: the tool bar looked the canvas up by the wrong key and every tool
 *     click was a no-op. The rectangle tool must create a shape, listed in
 *     the Layers panel;
 *   - #100: the right-click menu template carried its click handlers, so
 *     cloning it threw DataCloneError and no menu opened. On the web the menu
 *     goes to the in-app context menu, without any clone;
 *   - #148: that in-app menu was asked for but never drawn. It must show at
 *     the pointer, run the entry chosen, and close;
 *   - #149: on the web every design shared assets/design/design.json at the
 *     drive root, so a new design showed the shapes of earlier ones. Each
 *     design must start empty and keep its file in its own document folder;
 *   - opening mounts the editor twice: the design of the first, off the page,
 *     must not take the Layers panel from the one on screen.
 */
import { test, expect } from './support/fixtures'
import {
  createFromDashboard,
  dashboardHeading,
  expectOpenDocumentPersisted,
  openApp
} from './support/app'
import { STUB_ROOT } from './support/env'
import type { Locator, Page } from '@playwright/test'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

/** The design files on the stub's drive, relative to its root. */
function designFiles(): string[] {
  return (readdirSync(STUB_ROOT, { recursive: true }) as string[])
    .map((entry) => entry.split(path.sep).join('/'))
    .filter((entry) => /(^|\/)assets\/design\/[^/]+\.json$/.test(entry))
}

/** `home/<uuid>/<name>` of a file under `home/<uuid>/<name>/assets/design/`. */
function documentFolderOf(file: string): string {
  return file.split('/').slice(0, 3).join('/')
}

function readDriveFile(file: string): string {
  return readFileSync(path.join(STUB_ROOT, file), 'utf8')
}

/**
 * The content of a design file once it holds shapes and has stopped changing
 * (two reads half a second apart agree), so a late save of the canvas is not
 * mistaken for a change made by something else.
 */
async function settledDesignFile(file: string): Promise<string> {
  let previous = ''
  await expect
    .poll(
      () => {
        const content = readDriveFile(file)
        // Empty: the stub is in the middle of writing it.
        const settled =
          content !== '' && content === previous && JSON.parse(content).updates.length > 0
        previous = content
        return settled
      },
      { intervals: [500], timeout: 30_000 }
    )
    .toBe(true)
  return previous
}

/** Draws a rectangle in a new design and returns its file, once saved. */
async function newDesignWithRectangle(page: Page): Promise<{ file: string; content: string }> {
  const before = new Set(designFiles())
  const canvas = await openDesign(page)
  await drawRectangle(page, canvas)
  await expect(page.locator('.adobe-layer-row').filter({ visible: true })).toHaveCount(1)
  await expect.poll(() => designFiles().filter((file) => !before.has(file)).length).toBe(1)
  const file = designFiles().find((entry) => !before.has(entry))!
  return { file, content: await settledDesignFile(file) }
}

/** Opaque pixels of the canvas in a CSS-pixel rectangle. */
async function inkIn(
  canvas: Locator,
  area: { x: number; y: number; width: number; height: number }
): Promise<number> {
  return canvas.evaluate((element: HTMLCanvasElement, rect) => {
    const context = element.getContext('2d')
    if (!context) return -1
    const scale = element.width / element.getBoundingClientRect().width
    const x = Math.round(rect.x * scale)
    const y = Math.round(rect.y * scale)
    const data = context.getImageData(
      x,
      y,
      Math.max(1, Math.min(element.width - x, Math.round(rect.width * scale))),
      Math.max(1, Math.min(element.height - y, Math.round(rect.height * scale)))
    ).data
    let opaque = 0
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) opaque++
    return opaque
  }, area)
}

async function openDesign(page: Page): Promise<Locator> {
  await openApp(page)
  await createFromDashboard(page, 'Design')
  const canvas = page.locator('canvas.skia-canvas').first()
  await expect(canvas).toBeVisible({ timeout: 60_000 })
  // The browser really has no WebGL: this is the path under test.
  expect(
    await page.evaluate(() => {
      const probe = document.createElement('canvas')
      return Boolean(probe.getContext('webgl2') || probe.getContext('webgl'))
    })
  ).toBe(false)
  return canvas
}

async function drawRectangle(page: Page, canvas: Locator): Promise<void> {
  // A click on the canvas makes it the active node view, which shows its tools.
  await canvas.click({ position: { x: 40, y: 40 } })
  await page
    .getByTitle(/^Rectangle — /)
    .filter({ visible: true })
    .first()
    .click()
  await dragRectangle(page, canvas, 150)
}

/** With the Rectangle tool on: a 200 x 150 px one, `left` px from the canvas edge. */
async function dragRectangle(page: Page, canvas: Locator, left: number): Promise<void> {
  const box = await canvas.boundingBox()
  if (!box) throw new Error('the canvas has no box')
  await page.mouse.move(box.x + left, box.y + 150)
  await page.mouse.down()
  await page.mouse.move(box.x + left + 200, box.y + 300, { steps: 8 })
  await page.mouse.up()
}

test('without WebGL the canvas draws, and the rectangle tool creates a layer', async ({ page }) => {
  const canvas = await openDesign(page)
  const rows = page.locator('.adobe-layer-row')
  await expect(rows).toHaveCount(0)
  const whole = { x: 0, y: 0, width: 4000, height: 4000 }
  const before = await inkIn(canvas, whole)
  expect(before, 'the canvas has a 2D (software) surface').toBeGreaterThanOrEqual(0)

  await drawRectangle(page, canvas)

  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('Rectangle')
  // Drawn, not just listed: the canvas now has more ink than before.
  await expect.poll(() => inkIn(canvas, whole)).toBeGreaterThan(before)
  await expect(page.getByText(/WebGL is not available|surface could not be created/)).toHaveCount(0)
})

test('a shape is copied, cut and pasted with the keys and the ribbon', async ({
  page,
  context
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const canvas = await openDesign(page)
  const rows = page.locator('.adobe-layer-row').filter({ visible: true })
  await drawRectangle(page, canvas)
  await expect(rows).toHaveCount(1)
  await rows.first().click()
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(rows).toHaveCount(2)
  await page.getByText('Home', { exact: true }).first().click()
  await page
    .getByTitle(/^Cut — /)
    .first()
    .click()
  await expect(rows).toHaveCount(1)
  await page
    .getByTitle(/^Paste — /)
    .first()
    .click()
  await expect(rows).toHaveCount(2)
})

test('the Layers panel lists the design on screen, whichever loads last', async ({ page }) => {
  // The editor is mounted twice, and both load the design: create its file,
  // then look for a share next to it. The first look is held, so the design
  // that is off the page finishes last.
  let fileCreated = false
  let held = 0
  let released = 0
  await page.route('**/api/ipc/invoke', async (route) => {
    const json = route.request().headers()['content-type']?.includes('application/json')
    const { channel, args } = json ? route.request().postDataJSON() : {}
    const file = String(args?.[0] ?? '')
    if (channel === 'fs:writeFile' && file.endsWith('/assets/design/design.json')) {
      fileCreated = true
    }
    const hold =
      fileCreated &&
      held === 0 &&
      channel === 'fs:existsSync' &&
      file.endsWith('/assets/design/share.meta.json')
    if (!hold) return route.continue()
    held += 1
    await new Promise((resolve) => setTimeout(resolve, 2000))
    await route.fulfill({ response: await route.fetch() })
    released += 1
  })
  const canvas = await openDesign(page)
  await expect.poll(() => released).toBe(1)
  await drawRectangle(page, canvas)
  await expect(page.locator('.adobe-layer-row')).toHaveCount(1)
})

test('right-click asks for the in-app menu, without DataCloneError', async ({ page }) => {
  const canvas = await openDesign(page)
  await expect(page.locator('.adobe-layer-row')).toHaveCount(0)
  await drawRectangle(page, canvas)
  await expect(page.locator('.adobe-layer-row')).toHaveCount(1)

  // The web path hands the items to the in-app menu with a DOM event. Listen
  // for it (an event listener, nothing exposed by the app).
  const requested = page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        window.addEventListener(
          'show-web-menu',
          (event) =>
            resolve(
              ((event as CustomEvent<Array<{ label: string }>>).detail || []).map(
                (item) => item.label
              )
            ),
          { once: true }
        )
      })
  )
  const box = await canvas.boundingBox()
  if (!box) throw new Error('the canvas has no box')
  await page.mouse.click(box.x + 250, box.y + 220, { button: 'right' })
  const labels = await requested
  // A right-click on the shape selects it, so the object entries come first.
  expect(labels.slice(0, 6)).toEqual([
    'Duplicate',
    'Cut',
    'Copy',
    'Bring forward',
    'Send backward',
    'Delete'
  ])
  expect(labels).toContain('Reset position')
  // Uncaught errors (DataCloneError among them) fail the test in the guard.
})

/** The in-app menu is drawn at `x`: its left edge, whether it opens below or above. */
async function expectMenuAt(page: Page, x: number): Promise<void> {
  const menu = page.locator('.context-menu-root')
  await expect
    .poll(async () => {
      const box = (await menu.count()) === 1 ? await menu.boundingBox() : null
      return box ? Math.abs(box.x - x) : Infinity
    })
    .toBeLessThan(10)
}

test('the in-app menu appears on right-click', async ({ page }) => {
  const canvas = await openDesign(page)
  await drawRectangle(page, canvas)
  const rows = page.locator('.adobe-layer-row')
  await expect(rows).toHaveCount(1)
  const box = await canvas.boundingBox()
  if (!box) throw new Error('the canvas has no box')
  const shape = { x: box.x + 250, y: box.y + 220 }
  const menu = page.locator('.context-menu-root')
  const bringForward = menu.getByText('Bring forward', { exact: true })

  await page.mouse.click(shape.x, shape.y, { button: 'right' })
  await expect(bringForward).toBeVisible()
  await expectMenuAt(page, shape.x)
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)

  // A second right-click, off the shape, replaces the menu and its items. The
  // new menu is waited for first: between the two, no entry is shown at all.
  await page.mouse.click(shape.x, shape.y, { button: 'right' })
  await expect(bringForward).toBeVisible()
  await page.mouse.click(box.x + 60, box.y + 60, { button: 'right' })
  await expectMenuAt(page, box.x + 60)
  await expect(menu.getByText('Full width', { exact: true })).toBeVisible()
  await expect(bringForward).toHaveCount(0)
  await page.mouse.click(box.x + 20, box.y + 20)
  await expect(menu).toHaveCount(0)

  // A choice runs, and closes the menu.
  await page.mouse.click(shape.x, shape.y, { button: 'right' })
  await menu.getByText('Delete', { exact: true }).click()
  await expect(menu).toHaveCount(0)
  await expect(rows).toHaveCount(0)
})

/** A contextmenu event no mouse button made (button 0), on what is at that point. */
async function sendContextMenu(
  page: Page,
  init: { clientX: number; clientY: number; ctrlKey: boolean }
): Promise<void> {
  await page.evaluate((options) => {
    document
      .elementFromPoint(options.clientX, options.clientY)
      ?.dispatchEvent(
        new MouseEvent('contextmenu', { ...options, button: 0, bubbles: true, cancelable: true })
      )
  }, init)
}

/** Adds a text object, 260 x 80 px, `left` px from the left edge of the canvas. */
async function addText(page: Page, canvas: Locator, left: number): Promise<void> {
  await page
    .getByTitle(/^Add text — /)
    .filter({ visible: true })
    .first()
    .click()
  await canvas.click({ position: { x: left, y: 150 } })
  await expect(page.locator('.skia-text')).toBeVisible()
}

// With a menu open, its backdrop takes the pointerdown of the next click: the
// object under the pointer must still be picked, or Delete would remove the one
// picked before. A text is not drawn on the canvas, it is an element over it.
for (const [gesture, target] of [
  ['right-click', 'rectangle'],
  ['Mac Ctrl+click', 'rectangle'],
  ['right-click', 'text'],
  ['Mac Ctrl+click', 'text']
] as const) {
  test(`with a menu open, a ${gesture} on another object (${target}) picks it`, async ({
    page
  }) => {
    const canvas = await openDesign(page)
    await drawRectangle(page, canvas)
    const rows = page.locator('.adobe-layer-row')
    await expect(rows).toHaveCount(1)
    // The tool stays on after a shape: a click to select the canvas would draw.
    if (target === 'text') await addText(page, canvas, 480)
    else await dragRectangle(page, canvas, 480)
    await expect(rows).toHaveCount(2)
    // The Layers panel lists the shapes in the order they were drawn.
    const [firstRow, secondRow] = [rows.nth(0), rows.nth(1)]
    const box = await canvas.boundingBox()
    if (!box) throw new Error('the canvas has no box')
    const y = box.y + 190
    const first = box.x + 230
    const second = box.x + 580
    const menu = page.locator('.context-menu-root')

    // A new text is added to the selection: start from the first shape alone.
    await firstRow.click()
    await expect(secondRow).not.toHaveClass(/\bselected\b/)
    await page.mouse.click(first, y, { button: 'right' })
    await expectMenuAt(page, first)
    await expect(firstRow).toHaveClass(/\bselected\b/)
    await expect(secondRow).not.toHaveClass(/\bselected\b/)

    if (gesture === 'right-click') {
      await page.mouse.click(second, y, { button: 'right' })
    } else {
      // Only a Mac turns Ctrl+click into a contextmenu event (button 0 with
      // ctrlKey), so that event is sent by hand once the press closed the menu.
      await page.keyboard.down('Control')
      await page.mouse.move(second, y)
      await page.mouse.down()
      await expect(menu).toHaveCount(0)
      await sendContextMenu(page, { clientX: second, clientY: y, ctrlKey: true })
      await page.mouse.up()
      await page.keyboard.up('Control')
    }
    await expectMenuAt(page, second)
    await expect(secondRow).toHaveClass(/\bselected\b/)
    await expect(firstRow).not.toHaveClass(/\bselected\b/)

    // A menu opened from the keyboard (button 0, no ctrlKey) keeps the
    // selection, wherever the browser says it is.
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await sendContextMenu(page, { clientX: first, clientY: y, ctrlKey: false })
    await expectMenuAt(page, first)
    await expect(secondRow).toHaveClass(/\bselected\b/)
    await expect(firstRow).not.toHaveClass(/\bselected\b/)

    await menu.getByText('Delete', { exact: true }).click()
    await expect(rows).toHaveCount(1)
    await expect(rows).toContainText('Rectangle')
    // The first shape is the one left: it still answers a right-click.
    await page.mouse.click(first, y, { button: 'right' })
    await expect(menu.getByText('Bring forward', { exact: true })).toBeVisible()
  })
}

test('a right-click on a text of the selection keeps the whole selection', async ({ page }) => {
  const canvas = await openDesign(page)
  await drawRectangle(page, canvas)
  await addText(page, canvas, 480)
  const selected = page.locator('.adobe-layer-row.selected')
  // A new text joins the selection the rectangle was in.
  await expect(selected).toHaveCount(2)
  const box = await canvas.boundingBox()
  if (!box) throw new Error('the canvas has no box')
  const y = box.y + 190

  // From no menu, then with one open on the rectangle.
  await page.mouse.click(box.x + 580, y, { button: 'right' })
  await expectMenuAt(page, box.x + 580)
  await expect(selected).toHaveCount(2)
  await page.mouse.click(box.x + 230, y, { button: 'right' })
  await expectMenuAt(page, box.x + 230)
  await page.mouse.click(box.x + 580, y, { button: 'right' })
  await expectMenuAt(page, box.x + 580)
  await expect(selected).toHaveCount(2)
})

test('a new design starts empty and has a file of its own (#149)', async ({ page }) => {
  const rows = page.locator('.adobe-layer-row').filter({ visible: true })
  const before = new Set(designFiles())
  const created = (): string[] => designFiles().filter((file) => !before.has(file))

  const first = await newDesignWithRectangle(page)
  // Saved in its own document folder, nothing new at the drive root.
  expect(first.file).toMatch(/^home\/[^/]+\/[^/]+\/assets\/design\/[^/]+\.json$/)
  expect(created().filter((file) => file.startsWith('assets/'))).toEqual([])

  // A second design, from the dashboard.
  await page.getByRole('button', { name: 'Home', exact: true }).first().click()
  await expect(dashboardHeading(page)).toBeVisible()
  await createFromDashboard(page, 'Design')
  await expect.poll(() => created().length, { timeout: 60_000 }).toBe(2)
  await expect(page.locator('canvas.skia-canvas').filter({ visible: true })).toHaveCount(1)
  await expect(rows).toHaveCount(0)

  const second = created().find((file) => file !== first.file)!
  expect(documentFolderOf(second)).not.toBe(documentFolderOf(first.file))
  expect(created().filter((file) => file.startsWith('assets/'))).toEqual([])
  expect(readDriveFile(first.file)).toBe(first.content)
})

test('a design shows its shapes again after a reload (#149)', async ({ page }) => {
  await newDesignWithRectangle(page)
  await expectOpenDocumentPersisted()
  await page.reload()
  const canvas = page.locator('canvas.skia-canvas').filter({ visible: true }).first()
  await expect(canvas).toBeVisible({ timeout: 60_000 })
  await canvas.click({ position: { x: 40, y: 40 } })
  await expect(page.locator('.adobe-layer-row').filter({ visible: true })).toHaveCount(1)
})

test('the narrow ribbon undoes and redoes a shape (#120)', async ({ page }) => {
  const canvas = await openDesign(page)
  const whole = { x: 0, y: 0, width: 4000, height: 4000 }
  const blank = await inkIn(canvas, whole)
  await drawRectangle(page, canvas)
  await expect(page.locator('.adobe-layer-row').filter({ visible: true })).toHaveCount(1)

  // The Layers panel folds in a narrow window: the canvas itself is checked.
  await page.setViewportSize({ width: 700, height: 900 })
  const ribbon = page.locator('.mobile-ribbon').filter({ visible: true })
  await expect.poll(() => inkIn(canvas, whole)).toBeGreaterThan(blank)

  await ribbon.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => inkIn(canvas, whole)).toBe(blank)
  await ribbon.getByRole('button', { name: 'Redo' }).click()
  await expect.poll(() => inkIn(canvas, whole)).toBeGreaterThan(blank)
})
