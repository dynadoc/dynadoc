/**
 * Cut, copy, paste and the Format Painter, from the ribbon, the right-click menu and
 * the keys: in a text, a table, a sheet and a slide.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import { createFromDashboard, newTextDocument, openApp } from './support/app'
import { enterCell, selectCell, waitForSheet } from './support/sheet'

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

test.beforeEach(async ({ context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
})

const tool = (page: Page, name: RegExp): Locator =>
  page.locator('#ribbon, .ribbon, [class*="ribbon"]').getByTitle(name).first()
const paste = (page: Page): Locator => tool(page, /^Paste — /)
const copy = (page: Page): Locator => tool(page, /^Copy — /)
const cut = (page: Page): Locator => tool(page, /^Cut — /)
const painter = (page: Page): Locator => tool(page, /^Format Painter — /)
const menuRow = (page: Page, name: string): Locator =>
  page
    .locator('.menu-row')
    .filter({ has: page.locator('.menu-text', { hasText: new RegExp(`^${name}$`) }) })

/** Puts content in the clipboard, as another program does. */
async function fill(page: Page, html: string, text: string): Promise<void> {
  await page.evaluate(
    async ([html, text]) => {
      const blob = (type: string, data: string): Blob => new Blob([data], { type })
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': blob('text/html', html),
          'text/plain': blob('text/plain', text)
        })
      ])
    },
    [html, text]
  )
}
const clipboardText = (page: Page): Promise<string> =>
  page.evaluate(() => navigator.clipboard.readText())

/** Sets the content, and waits for it. */
async function put(editor: Locator, html: string): Promise<void> {
  await editor.evaluate((element, html) => {
    const { editor } = element as HTMLElement & {
      editor: { commands: Record<string, CallableFunction> }
    }
    editor.commands.setContent(html)
  }, html)
}
/** What the selected cell holds. */
const formulaBar = (page: Page): Locator =>
  page.locator('.fortune-fx-input').filter({ visible: true }).first()
const select = async (line: Locator): Promise<void> => {
  // The tools of the last selection go away with the pointer: they may be over this line.
  await line.page().mouse.move(5, 400)
  await line.click({ clickCount: 3 })
}

test('the ribbon copies, cuts and pastes with the look of the text', async ({ page }) => {
  const editor = await newTextDocument(page)
  await put(editor, '<p>one <strong>bold</strong> text</p><p>two</p><p>end</p>')
  await select(editor.getByText('two'))
  await cut(page).click()
  await expect(editor.getByText('two')).toHaveCount(0)
  expect((await clipboardText(page)).trim()).toBe('two')

  await select(editor.locator('p').first())
  await copy(page).click()
  await editor.getByText('end').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await paste(page).click()
  await expect(editor.getByText('bold')).toHaveCount(2)
  await expect(editor.getByText('bold').nth(1)).toHaveCSS('font-weight', '700')
  // The keyboard stays with the text.
  await page.keyboard.type('!')
  await expect(editor).toContainText('!')
})

test('a key pressed right after a click acts where the click was, on a busy page', async ({
  page
}) => {
  const editor = await newTextDocument(page)
  await put(editor, '<p>one</p><p>end</p>')
  await select(editor.getByText('one'))
  await copy(page).click()
  const box = await editor.getByText('end').boundingBox()
  if (!box) throw new Error('not on screen')
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }

  // The click and the key wait together while the page works, as on a long document.
  const mouse = { ...at, button: 'left', clickCount: 1 } as const
  const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }
  const input = await page.context().newCDPSession(page)
  await page.evaluate(() => {
    setTimeout(() => {
      const until = performance.now() + 700
      while (performance.now() < until);
    }, 50)
  })
  await page.waitForTimeout(150)
  await Promise.all([
    input.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...mouse }),
    input.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...mouse }),
    input.send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...key }),
    input.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key })
  ])
  await expect(editor.locator('p')).toHaveCount(3)
  await expect(editor.locator('p').first()).toHaveText('one')
})

test('each way to paste does what it says', async ({ page }) => {
  const editor = await newTextDocument(page)
  await fill(
    page,
    '<p style="color: rgb(255, 0, 0); font-size: 40px">red <b>strong</b></p><ul><li>item</li></ul>',
    'red strong\nitem'
  )
  const pasteAs = async (name: string): Promise<void> => {
    await put(editor, '<p>x</p>')
    await editor.click({ button: 'right' })
    await menuRow(page, 'Paste Options').hover()
    await menuRow(page, name).click()
  }
  await pasteAs('Keep Source Formatting')
  await expect(editor.getByText('red')).toHaveCSS('color', 'rgb(255, 0, 0)')
  await expect(editor.locator('li')).toContainText('item')

  await pasteAs('Matching Current Format')
  await expect(editor.getByText('red')).not.toHaveCSS('color', 'rgb(255, 0, 0)')
  await expect(editor.getByText('strong')).toHaveCSS('font-weight', '700')
  await expect(editor.locator('li')).toContainText('item')

  await pasteAs('Unformatted Text')
  await expect(editor).toContainText('red strong')
  await expect(editor.getByText('red strong')).not.toHaveCSS('font-size', '40px')
  await expect(editor.locator('li')).toHaveCount(0)
})

test('a paste from Word keeps what its styles give to a text', async ({ page }) => {
  const editor = await newTextDocument(page)
  await editor.click()
  await editor.evaluate((element) => {
    const data = new DataTransfer()
    data.setData(
      'text/html',
      `<html><head><style><!-- p.MsoNormal { font-size: 20pt; color: windowtext }
        p.Note { color: rgb(0, 0, 255) } --></style></head><body>
        <p class="MsoNormal">large</p>
        <p class="Note">blue <span style="color: rgb(255, 0, 0)">own</span>
        <i>slanted</i> <b><u>both</u></b></p></body></html>`
    )
    data.setData('text/plain', 'large blue own')
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
    )
  })
  await expect(editor.getByText('large')).toHaveCSS('font-size', /^26\.6/)
  await expect(editor.getByText('blue')).toHaveCSS('color', 'rgb(0, 0, 255)')
  await expect(editor.getByText('own')).toHaveCSS('color', 'rgb(255, 0, 0)')
  const slanted = editor.getByText('slanted')
  await expect(slanted).toHaveCSS('font-style', 'italic')
  await expect(slanted).toHaveCSS('color', 'rgb(0, 0, 255)')
  const both = editor.getByText('both')
  await expect(both).toHaveCSS('font-weight', '700')
  await expect(both).toHaveCSS('text-decoration-line', 'underline')
})

test('text is pasted as text: lines stay, and tags are words', async ({ page }) => {
  const editor = await newTextDocument(page)
  await page.evaluate(() => navigator.clipboard.writeText('first\nsecond <b>not a tag</b>'))
  await paste(page).click()
  await expect(editor.getByText('second <b>not a tag</b>')).toBeVisible()
  expect(await editor.evaluate((element) => (element as HTMLElement).innerText)).toMatch(
    /first\s*\n+\s*second/
  )
})

test('Paste Special can become the usual way to paste', async ({ page }) => {
  const editor = await newTextDocument(page)
  await fill(page, '<p style="color: rgb(255, 0, 0)">red</p>', 'red')
  await editor.click({ button: 'right' })
  await menuRow(page, 'Paste Options').hover()
  await menuRow(page, 'Paste Special...').click()
  const dialog = page.getByRole('dialog', { name: 'Paste Special' })
  await dialog.getByText('Unformatted Text').click()
  await dialog.getByText('Always paste this way').click()
  await dialog.getByRole('button', { name: 'OK' }).click()
  await expect(editor.getByText('red')).not.toHaveCSS('color', 'rgb(255, 0, 0)')
  // The keys follow it as well.
  await page.keyboard.press('Enter')
  await page.keyboard.press(`${MOD}+v`)
  await expect(editor.getByText('red')).toHaveCount(2)
  await expect(editor.getByText('red').nth(1)).not.toHaveCSS('color', 'rgb(255, 0, 0)')
})

test('the right-click menu works on cells of a table', async ({ page }) => {
  const editor = await newTextDocument(page)
  await put(
    editor,
    '<table><tbody><tr><td>a1</td><td>b1</td></tr><tr><td>a2</td><td>b2</td></tr></tbody></table><p>after</p>'
  )
  await editor.getByText('a1').dragTo(editor.getByText('b2'))
  await editor.getByText('b2').click({ button: 'right' })
  await menuRow(page, 'Copy').click()
  // Its start: the middle is under the button that adds a row.
  await editor.getByText('after').click({ position: { x: 5, y: 8 } })
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await paste(page).click()
  await expect(editor.locator('table')).toHaveCount(2)
  await expect(editor.locator('table').nth(1)).toContainText('b2')
})

test('a picture in the clipboard is pasted as a picture of the document', async ({ page }) => {
  const editor = await newTextDocument(page)
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 40
    canvas.getContext('2d')!.fillRect(0, 0, 40, 40)
    const picture = await new Promise<Blob>((done) => canvas.toBlob((blob) => done(blob!)))
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })])
  })
  await paste(page).click()
  await expect(editor.locator('img').first()).toBeVisible({ timeout: 20_000 })
  await expect
    .poll(() =>
      editor
        .locator('img')
        .first()
        .evaluate((img) => (img as HTMLImageElement).naturalWidth)
    )
    .toBe(40)
})

test('the Format Painter gives a look once, or until Escape', async ({ page }) => {
  const editor = await newTextDocument(page)
  await put(
    editor,
    '<h2 style="text-align: center"><span style="color: rgb(0, 0, 255)">look</span></h2><p>alpha</p><p>beta</p><p>gamma</p>'
  )
  const isBlue = (word: string): Promise<void> =>
    expect(editor.getByText(word, { exact: true })).toHaveCSS('color', 'rgb(0, 0, 255)')
  await select(editor.getByText('look'))
  await painter(page).click()
  await select(editor.getByText('alpha'))
  await isBlue('alpha')
  await expect(editor.locator('h2')).toHaveCount(2)
  // It was for one text only.
  await select(editor.getByText('beta'))
  await page.waitForTimeout(200)
  await expect(editor.getByText('beta', { exact: true })).not.toHaveCSS('color', 'rgb(0, 0, 255)')

  await select(editor.getByText('look'))
  await painter(page).dblclick()
  await select(editor.getByText('beta'))
  await isBlue('beta')
  await select(editor.getByText('gamma'))
  await isBlue('gamma')
  await page.keyboard.press('Escape')
  await expect(page.locator('html')).not.toHaveClass(/is-format-painting/)
})

test('the ribbon copies, cuts and pastes the cells of a sheet', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await enterCell(page, 'A1', '41')
  await selectCell(page, 'A1')
  await copy(page).click()
  await selectCell(page, 'B2')
  await paste(page).click()
  await selectCell(page, 'A1')
  await selectCell(page, 'B2')
  await expect(formulaBar(page)).toHaveText('41')

  await cut(page).click()
  await selectCell(page, 'C3')
  await paste(page).click()
  await selectCell(page, 'B2')
  await expect(formulaBar(page)).toHaveText('')
  await selectCell(page, 'C3')
  await expect(formulaBar(page)).toHaveText('41')
})

test('the keys copy the cells of a sheet', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Spreadsheet')
  await waitForSheet(page)
  await enterCell(page, 'A1', '12')
  await selectCell(page, 'A1')
  await page.keyboard.press(`${MOD}+c`)
  await expect.poll(async () => (await clipboardText(page)).trim()).toBe('12')
  await selectCell(page, 'C2')
  await page.keyboard.press(`${MOD}+v`)
  await selectCell(page, 'A1')
  await selectCell(page, 'C2')
  await expect(formulaBar(page)).toHaveText('12')
})

test('the objects of a slide are copied, cut and pasted', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Presentation')
  const stage = page.locator('.konvajs-content').filter({ visible: true }).first()
  await expect(stage).toBeVisible({ timeout: 60_000 })
  await page.getByTitle('New slide', { exact: true }).click()
  await page.getByRole('menuitem', { name: 'Title and content' }).click()
  await expect(page.locator('.konvajs-content')).toHaveCount(2)
  const slide = page.locator('.konvajs-content').last()
  await slide.scrollIntoViewIfNeeded()
  const box = (await slide.boundingBox())!
  const scale = box.width / 1280
  // The title is at 64..1216 by 40..150 of the slide.
  const title = { x: box.x + 640 * scale, y: box.y + 95 * scale }
  const titles = page
    .locator('.tiptap.ProseMirror:not(.rm-with-pagination)')
    .filter({ hasText: 'Mon titre' })
  await page.mouse.dblclick(title.x, title.y)
  await expect(page.locator('.tiptap.ProseMirror-focused:not(.rm-with-pagination)')).toBeVisible()
  await page.keyboard.type('Mon titre', { delay: 30 })
  await expect(titles).toHaveCount(1)
  // Away from it, then a click on its edge: inside, it would put the cursor in the words.
  await page.mouse.click(box.x + 20 * scale, box.y + 300 * scale)
  await page.mouse.click(title.x, box.y + 148 * scale)

  await page.keyboard.press(`${MOD}+c`)
  await page.keyboard.press(`${MOD}+v`)
  await expect(titles).toHaveCount(2)
  await cut(page).click()
  await expect(titles).toHaveCount(1)
  await paste(page).click()
  await expect(titles).toHaveCount(2)
  await page.keyboard.press(`${MOD}+z`)
  await expect(titles).toHaveCount(1)
})

test('the ribbon works in a header and in a code block', async ({ page }) => {
  const editor = await newTextDocument(page)
  await put(editor, '<p>body</p><pre><code>let a = 1</code></pre><p>end</p>')
  await fill(page, '<p><b>bold</b> words</p>', 'bold words')
  await editor.locator('pre code').click()
  await paste(page).click()
  await expect(editor.locator('pre code')).toContainText('bold words')
  await expect(editor.locator('pre b, pre strong')).toHaveCount(0)
  await expect(editor.locator('pre')).toHaveCount(1)

  const header = page.locator('[data-role="header-footer-editor"]')
  const place = (await page.locator('.rm-first-page-header').boundingBox())!
  await page.mouse.dblclick(place.x + place.width / 2, place.y + place.height / 2)
  await expect(header.locator('.text .ProseMirror')).toBeFocused()
  await page.keyboard.type('Title')
  await page.keyboard.press(`${MOD}+a`)
  await page.getByText('Home', { exact: true }).first().click()
  await cut(page).click()
  await expect(header.locator('.text .ProseMirror')).not.toContainText('Title')
  expect((await clipboardText(page)).trim()).toBe('Title')
  await paste(page).click()
  await expect(header.locator('.text .ProseMirror')).toContainText('Title')
  await expect(editor.getByText('body', { exact: true })).toHaveCount(1)
})
