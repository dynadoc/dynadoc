/**
 * Insert > Shapes: each shape is drawn with the pointer, moved, changed and removed,
 * in a text, a header, a slide and a design. It is saved with the document.
 */
import { build } from 'esbuild'
import type { Locator, Page } from '@playwright/test'
import { test, expect } from './support/fixtures'
import { createFromDashboard, expectSavedToDisk, newTextDocument, openApp } from './support/app'

const gallery = (page: Page): Locator => page.locator('[data-role="shape-gallery"]')
const shapes = (page: Page): Locator => page.locator('.tiptap .doc-shape')
const tools = (page: Page): Locator => page.getByRole('toolbar', { name: 'Shape', exact: true })

interface Look {
  preset: string
  x: number
  y: number
  width: number
  height: number
  wrap: string
  order?: number
  angle?: number
  fill?: string
  stroke?: string
  group?: string
  flipH?: boolean
  path?: { d: string }
  adjust?: Record<string, number>
  text?: unknown
}
/** The shapes as the document has them. */
const saved = (page: Page): Promise<Look[]> =>
  page
    .locator('.tiptap.ProseMirror')
    .first()
    .evaluate((element) => {
      const found: Look[] = []
      const { editor } = element as HTMLElement & {
        editor: {
          state: {
            doc: {
              descendants: (
                each: (node: { type: { name: string }; attrs: { shape: Look } }) => void
              ) => void
            }
          }
        }
      }
      editor.state.doc.descendants((node) => {
        if (node.type.name === 'docShape') found.push(node.attrs.shape)
      })
      return found
    })

const ribbonMenu = (page: Page, name: string): Locator =>
  page.locator('.rb-tool.rb-split:visible').filter({ hasText: name })

async function openGallery(page: Page): Promise<void> {
  await page.locator('.ribbon-tab-list > button').filter({ hasText: 'Insert' }).click()
  await ribbonMenu(page, 'Shapes').click()
  await expect(gallery(page)).toBeVisible()
}

async function drag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 3 })
  await page.mouse.move(...to, { steps: 3 })
  await page.mouse.up()
}

/** Draws a shape in the text, from a place of the page. */
async function draw(page: Page, id: string, x: number, y: number, w = 120, h = 80): Promise<void> {
  await openGallery(page)
  await gallery(page).locator(`[data-shape-kind="${id}"]`).last().click()
  await expect(page.locator('html')).toHaveClass(/is-drawing-shape/)
  const box = (await page.locator('.tiptap.ProseMirror').first().boundingBox())!
  await drag(page, [box.x + x, box.y + y], [box.x + x + w, box.y + y + h])
  await expect(page.locator('html')).not.toHaveClass(/is-drawing-shape/)
}

async function textDocument(page: Page): Promise<Locator> {
  const editor = await newTextDocument(page)
  await editor.evaluate((element) => {
    const { editor } = element as HTMLElement & {
      editor: { commands: Record<string, CallableFunction> }
    }
    const words = 'The quick brown fox jumps over the lazy dog. '.repeat(8)
    editor.commands.setContent(`<p>${words}</p>`.repeat(5))
  })
  return editor
}

/** Whether words are under a shape. */
const isCovered = (editor: Locator): Promise<boolean> =>
  editor.evaluate((element) => {
    const shape = element.querySelector('.doc-shape-inside')!.getBoundingClientRect()
    const range = document.createRange()
    return [...element.querySelectorAll('p')].some((p) =>
      [...p.childNodes].some((node) => {
        if (node.nodeType !== 3) return false
        range.selectNodeContents(node)
        return [...range.getClientRects()].some(
          ({ left, right, top, bottom }) =>
            left < shape.right - 1 &&
            right > shape.left + 1 &&
            top < shape.bottom - 3 &&
            bottom > shape.top + 3
        )
      })
    )
  })

test('the gallery has the shapes of Office, and each one can be drawn', async ({ page }) => {
  await textDocument(page)
  await openGallery(page)
  for (const name of [
    'Lines',
    'Rectangles',
    'Basic shapes',
    'Block arrows',
    'Equation shapes',
    'Flowchart',
    'Stars and banners',
    'Callouts'
  ]) {
    await expect(gallery(page).getByRole('group', { name, exact: true })).toBeVisible()
  }
  expect(await gallery(page).getByRole('button').count()).toBeGreaterThanOrEqual(160)
  await page.keyboard.press('Escape')

  await draw(page, 'star5', 200, 200)
  await expect(shapes(page)).toHaveCount(1)
  const [star] = await saved(page)
  expect(star).toMatchObject({ preset: 'star5', width: 120, height: 80 })
  const box = (await shapes(page).locator('.doc-shape-inside').boundingBox())!
  const editor = (await page.locator('.tiptap.ProseMirror').first().boundingBox())!
  expect(Math.abs(box.x - editor.x - 200)).toBeLessThan(3)
  expect(Math.abs(box.y - editor.y - 200)).toBeLessThan(3)

  // A press without a drag gives the usual size. The shape is in the recent ones.
  await openGallery(page)
  await expect(
    gallery(page).getByRole('group', { name: 'Recently used shapes' }).getByRole('button')
  ).toHaveCount(1)
  await gallery(page).locator('[data-shape-kind="cloud"]').click()
  await page.mouse.click(editor.x + 420, editor.y + 300)
  await expect(shapes(page)).toHaveCount(2)
  expect((await saved(page)).find(({ preset }) => preset === 'cloud')).toMatchObject({
    width: 144,
    height: 96
  })
})

test('a shape is moved, resized, turned and adjusted, and each step is undone', async ({
  page
}) => {
  await textDocument(page)
  await draw(page, 'roundRect', 200, 200)
  const inside = shapes(page).locator('.doc-shape-inside')
  let box = (await inside.boundingBox())!
  await drag(page, [box.x + 60, box.y + 40], [box.x + 100, box.y + 110])
  const moved = (await inside.boundingBox())!
  expect(Math.abs(moved.x - box.x - 40)).toBeLessThan(8)
  expect(Math.abs(moved.y - box.y - 70)).toBeLessThan(2)

  const corner = (await page.locator('.shape-handle.is-size[data-handle="1,1"]').boundingBox())!
  await drag(page, [corner.x + 5, corner.y + 5], [corner.x + 45, corner.y + 25])
  expect((await saved(page))[0]).toMatchObject({ width: 160, height: 100 })

  const yellow = (await page.locator('.shape-handle.is-adjust').boundingBox())!
  await drag(page, [yellow.x + 5, yellow.y + 5], [yellow.x + 30, yellow.y + 5])
  expect((await saved(page))[0].adjust!.adj).toBeGreaterThan(20000)

  box = (await inside.boundingBox())!
  const turn = (await page.locator('.shape-handle.is-turn').boundingBox())!
  await drag(page, [turn.x + 5, turn.y + 5], [box.x + box.width + 60, box.y + box.height / 2])
  expect((await saved(page))[0].angle).toBe(90)

  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  expect((await saved(page))[0].angle).toBeUndefined()
  await page.keyboard.press('Delete')
  await expect(shapes(page)).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(shapes(page)).toHaveCount(1)
})

test('a shape has a text, colors, an outline and a place around the words', async ({ page }) => {
  const editor = await textDocument(page)
  await draw(page, 'rect', 200, 150, 160, 90)
  await expect(tools(page)).toBeVisible()
  await page.keyboard.type('Hello shape')
  await expect(shapes(page).locator('.is-live')).toHaveText('Hello shape')
  await page.keyboard.press('Escape')
  await expect(shapes(page).locator('.doc-shape-text')).toHaveText('Hello shape')

  await tools(page).getByLabel('Fill', { exact: true }).fill('#ff0000')
  await tools(page).getByLabel('Outline', { exact: true }).fill('#0000ff')
  await tools(page).getByLabel('Outline width').selectOption('3')
  expect((await saved(page))[0]).toMatchObject({
    fill: '#ff0000',
    stroke: '#0000ff',
    strokeWidth: 3
  })

  const covered = (): Promise<boolean> => isCovered(editor)
  expect(await covered()).toBe(true)
  const wrap = tools(page).getByLabel('Wrap Text')
  for (const kind of ['square', 'topBottom']) {
    await wrap.selectOption(kind)
    await expect.poll(covered).toBe(false)
  }
  await wrap.selectOption('behind')
  await expect(shapes(page)).toHaveClass(/is-behind/)
  await wrap.selectOption('inline')
  await expect(shapes(page)).toHaveClass(/is-inline/)
})

test('several shapes are aligned, grouped, ordered, merged and copied', async ({ page }) => {
  await textDocument(page)
  await draw(page, 'rect', 150, 150)
  await draw(page, 'ellipse', 220, 190)
  await draw(page, 'triangle', 420, 330)
  const at = async (preset: string): Promise<{ x: number; y: number }> => {
    const ids = await saved(page)
    const i = ids.findIndex((shape) => shape.preset === preset)
    const box = (await shapes(page).nth(i).locator('.doc-shape-inside').boundingBox())!
    return { x: box.x, y: box.y }
  }
  // The tools of the last one are over the others.
  await page.keyboard.press('Escape')
  const box = await at('rect')
  await page.mouse.click(box.x + 15, box.y + 15)
  const other = await at('ellipse')
  await page.keyboard.down('Shift')
  await page.mouse.click(other.x + 100, other.y + 50)
  await page.keyboard.up('Shift')
  await expect(page.locator('.doc-shape.is-selected')).toHaveCount(2)

  const choose = async (menu: string, entry: string): Promise<void> => {
    await page.locator('.ribbon-tab-list > button').filter({ hasText: 'Drawing' }).click()
    await ribbonMenu(page, menu).click()
    await page
      .getByRole('menuitem', { name: entry, exact: true })
      .or(page.getByText(entry, { exact: true }))
      .last()
      .click()
  }
  await choose('Align', 'Align Top')
  await expect
    .poll(async () => Math.abs((await at('rect')).y - (await at('ellipse')).y))
    .toBeLessThan(2)
  await choose('Group', 'Group')
  const groups = (await saved(page)).map(({ group }) => group).filter(Boolean)
  expect(groups).toHaveLength(2)
  await page.keyboard.press('ControlOrMeta+d')
  await expect(shapes(page)).toHaveCount(5)
  await page.keyboard.press('Delete')
  await expect(shapes(page)).toHaveCount(3)

  await page.keyboard.press('Escape')
  const again = await at('rect')
  await page.mouse.click(again.x + 15, again.y + 15)
  await expect(page.locator('.doc-shape.is-selected')).toHaveCount(2)
  await page.keyboard.press('ControlOrMeta+c')
  await page.keyboard.press('ControlOrMeta+v')
  await expect(shapes(page)).toHaveCount(5)
  await page.keyboard.press('ControlOrMeta+x')
  await expect(shapes(page)).toHaveCount(3)

  await page.keyboard.press('Escape')
  const last = await at('rect')
  await page.mouse.click(last.x + 15, last.y + 15)
  await choose('Merge Shapes', 'Union')
  await expect(shapes(page)).toHaveCount(2)
  expect((await saved(page)).filter(({ path }) => path)).toHaveLength(1)
})

test('lines are drawn from one end to the other, and by hand', async ({ page }) => {
  await textDocument(page)
  await draw(page, 'arrow', 400, 250, -150, 60)
  expect((await saved(page))[0]).toMatchObject({
    preset: 'line',
    flipH: true,
    width: 150,
    height: 60
  })
  await expect(page.locator('.shape-handle.is-end')).toHaveCount(2)
  await draw(page, 'scribble', 200, 350, 100, 40)
  expect((await saved(page)).filter(({ path }) => path)).toHaveLength(1)
})

test('the menu of a shape changes it', async ({ page }) => {
  await textDocument(page)
  await draw(page, 'rect', 200, 150)
  await shapes(page).locator('.doc-shape-inside').click({ button: 'right' })
  await page.getByText('Shape Options', { exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Shape Options' })
  await dialog.getByLabel('Rotation').fill('45')
  await dialog.getByLabel('Transparency').fill('50')
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  expect((await saved(page))[0]).toMatchObject({ angle: 45, opacity: 0.5, width: 120, height: 80 })
})

test('a header has the same shapes', async ({ page }) => {
  await textDocument(page)
  const edge = page.locator('.rm-first-page-header').first()
  await edge.dblclick()
  await page.getByRole('button', { name: 'Shapes', exact: true }).first().click()
  await gallery(page).locator('[data-shape-kind="heart"]').click()
  await expect(page.locator('.edge-object svg path:visible').first()).toBeVisible()
})

test('a slide gets a shape of the gallery where it is drawn', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Presentation')
  const slide = page.locator('.konvajs-content').last()
  await expect(slide).toBeVisible()
  await openGallery(page)
  await gallery(page).locator('[data-shape-kind="heart"]').click()
  const box = (await slide.boundingBox())!
  await drag(
    page,
    [box.x + box.width * 0.6, box.y + box.height * 0.3],
    [box.x + box.width * 0.8, box.y + box.height * 0.6]
  )
  await expect(page.locator('html')).not.toHaveClass(/is-drawing-shape/)
  await page.screenshot({ path: test.info().outputPath('slide.png') })
})

test('a shape is saved with the document, and printed', async ({ page }) => {
  await textDocument(page)
  await draw(page, 'flowChartDecision', 200, 150, 160, 100)
  await page.keyboard.type('Inside the shape')
  await page.keyboard.press('Escape')
  await expect(page.locator('#status-bar [data-count="words"]')).toHaveText('Words: 363')
  await tools(page).getByLabel('Wrap Text').selectOption('square')
  const before = await saved(page)
  await expectSavedToDisk('Inside the shape')
  await page.reload()
  await expect(shapes(page)).toHaveCount(1)
  expect(await saved(page)).toEqual(before)
  await expect(shapes(page).locator('.doc-shape-text')).toHaveText('Inside the shape')
  await page.emulateMedia({ media: 'print' })
  await expect.poll(() => isCovered(page.locator('.tiptap.ProseMirror').first())).toBe(false)
  await expect(shapes(page).locator('svg path').first()).toBeVisible()
  await expect(page.locator('.shape-handle:visible')).toHaveCount(0)
  await page.emulateMedia({ media: 'screen' })

  // A selected shape is read without its handles.
  await shapes(page).locator('.doc-shape-inside').click()
  await expect(page.locator('.tiptap .shape-handle').first()).toBeVisible()
  await page
    .locator('#status-bar')
    .getByRole('button', { name: 'Reading View', exact: true })
    .click()
  const reading = page.getByRole('dialog', { name: 'Reading View' })
  await expect(reading.locator('.doc-shape-text')).toHaveText('Inside the shape')
  await expect(reading.locator('.shape-handle')).toHaveCount(0)
})

test('a design gets a shape of the gallery where it is drawn', async ({ page }) => {
  await openApp(page)
  await createFromDashboard(page, 'Design')
  const canvas = page.locator('canvas.skia-canvas').first()
  await expect(canvas).toBeVisible({ timeout: 60_000 })
  await openGallery(page)
  await gallery(page).locator('[data-shape-kind="cloud"]').click()
  const box = (await canvas.boundingBox())!
  const clean = await canvas.screenshot()
  await drag(page, [box.x + 120, box.y + 120], [box.x + 300, box.y + 240])
  await expect(page.locator('html')).not.toHaveClass(/is-drawing-shape/)
  await expect.poll(async () => (await canvas.screenshot()).equals(clean)).toBe(false)
  await page.screenshot({ path: test.info().outputPath('design.png') })
})

interface WordLine {
  attrs?: { textAlign?: string }
  content: { text: string }[]
}
type WordShape = Look & { id: string; text: { content: WordLine[] } }

/** A page with what reads and writes the shapes of Word files, as `word`. */
async function openWordTools(page: Page): Promise<void> {
  const services = 'src/renderer/src/services'
  const { outputFiles } = await build({
    stdin: {
      contents: `import JSZip from 'jszip'
        export { JSZip }
        export * from './${services}/export/docxShapes'
        export * from './${services}/conversion/docxShapesImport'`,
      resolveDir: process.cwd()
    },
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'word',
    platform: 'browser'
  })
  // A page of the server: the ids of shapes need a secure address, which a blank page is not.
  await page.route('**/word-test', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<p>Word</p>' })
  )
  await page.goto('/word-test')
  await page.addScriptTag({ content: outputFiles[0].text })
}

test('a shape that went to Word comes back as it was', async ({ page }) => {
  await openWordTools(page)
  const look = { stroke: '#1f6f68', strokeWidth: 2, fill: '#d5f2ee' }
  const text = (words: string): object => ({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: { textAlign: 'center' },
        content: [
          {
            type: 'text',
            text: words,
            marks: [
              {
                type: 'textStyle',
                attrs: { fontSize: '12pt', color: '#ff0000', fontWeight: 'bold' }
              }
            ]
          }
        ]
      }
    ]
  })
  const given = [
    {
      ...look,
      preset: 'rightArrow',
      x: 96,
      y: 10,
      width: 200,
      height: 100,
      angle: 90,
      wrap: 'square',
      order: 0,
      adjust: { adj1: 30000, adj2: 50000 },
      text: text('A & B')
    },
    {
      preset: 'line',
      x: -20,
      y: 40,
      width: 120,
      height: 60,
      wrap: 'front',
      order: 1,
      flipH: true,
      end: 'triangle',
      dash: 'dash',
      stroke: '#000000',
      strokeWidth: 1
    },
    {
      ...look,
      preset: 'rect',
      x: 0,
      y: 0,
      width: 50,
      height: 40,
      wrap: 'behind',
      order: 2,
      path: { d: 'M0 0C10 0 20 40 50 40', width: 50, height: 40 },
      fill: undefined
    },
    {
      ...look,
      preset: 'rect',
      x: 0,
      y: 0,
      width: 192,
      height: 96,
      wrap: 'topBottom',
      order: 3,
      isTextBox: true,
      effect: 'shadow'
    },
    { ...look, preset: 'heart', x: 0, y: 0, width: 60, height: 50, wrap: 'inline', order: 0 }
  ]
  const shown = JSON.parse(JSON.stringify(given))
  const { back, html } = await page.evaluate(async (shapes) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { JSZip, addShapesToDocx, takeWordShapes, putWordShapes } = (window as any).word
    const zip = new JSZip()
    const runs = shapes.map((_: unknown, i: number) => `<w:r><w:t>DDOCSHAPE${i}X</w:t></w:r>`)
    zip.file(
      'word/document.xml',
      `<w:document><w:body><w:p>${runs.join('')}</w:p></w:body></w:document>`
    )
    const file = await addShapesToDocx(await zip.generateAsync({ type: 'uint8array' }), shapes)
    const taken = await takeWordShapes(file)
    const html = putWordShapes('<p>DDOCSHAPE0X</p>', taken.shapes)
    const box = new DOMParser().parseFromString(html, 'text/html').querySelector('span')!
    return { back: taken.shapes, html: JSON.parse(box.dataset.docShape!) }
  }, shown)
  expect(html).toEqual(back[0])
  expect(back.map(({ id, ...shape }: { id: string }) => (expect(id).toBeTruthy(), shape))).toEqual(
    shown
  )
})

test('the text boxes of older Word files are read', async ({ page }) => {
  await openWordTools(page)
  const words = 'Boîte texte avec accents : éèàç'
  const pict = (inside: string): string => `<w:p><w:r><w:pict>${inside}</w:pict></w:r></w:p>`
  const boxOf = (style: string, more = '', before = ''): string =>
    `<w:p><w:r><w:t>Avant la boîte</w:t></w:r><w:r><w:pict><v:shapetype id="_x0000_t202" o:spt="202"/><v:shape type="#_x0000_t202" style="${style}" fillcolor="#d5f2ee [3204]" strokecolor="red" strokeweight="1.5pt"><v:textbox><w:txbxContent>${before}<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>${words}</w:t></w:r></w:p></w:txbxContent></v:textbox>${more}</v:shape></w:pict></w:r></w:p><w:p><w:r><w:t>Après la boîte</w:t></w:r></w:p>`
  const read = (
    body: string
  ): Promise<{ body: string; html: string; shapes: WordShape[] } | null> =>
    page.evaluate(async (body) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { JSZip, takeWordShapes, putWordShapes } = (window as any).word
      const spaces = [
        'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
        'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"',
        'xmlns:v="urn:schemas-microsoft-com:vml"',
        'xmlns:o="urn:schemas-microsoft-com:office:office"',
        'xmlns:w10="urn:schemas-microsoft-com:office:word"'
      ].join(' ')
      const zip = new JSZip()
      zip.file('word/document.xml', `<w:document ${spaces}><w:body>${body}</w:body></w:document>`)
      const taken = await takeWordShapes(await zip.generateAsync({ type: 'uint8array' }))
      if (!taken) return null
      const next = await JSZip.loadAsync(taken.file)
      const left = await next.file('word/document.xml').async('string')
      return { body: left, html: putWordShapes(left, taken.shapes), shapes: taken.shapes }
    }, body)

  const floating = await read(
    boxOf(
      'position:absolute;margin-left:36pt;margin-top:12pt;width:150pt;height:75pt;z-index:251659264',
      '<w10:wrap type="square"/>'
    )
  )
  expect(floating!.body).not.toMatch(/<w:pict|éèàç/)
  expect(floating!.body).toMatch(/Avant la boîte.*DDOCSHAPE0X.*Après la boîte/)
  expect(floating!.html.split('data-doc-shape').length).toBe(2)
  expect(floating!.html.split(words).length).toBe(2)
  const [{ id, text, ...shape }] = floating!.shapes
  expect(id).toBeTruthy()
  expect(shape).toEqual({
    preset: 'rect',
    x: 48,
    y: 16,
    width: 200,
    height: 100,
    wrap: 'square',
    order: 0,
    fill: '#d5f2ee',
    stroke: '#ff0000',
    strokeWidth: 2,
    isTextBox: true
  })
  expect(text.content[0].attrs?.textAlign).toBe('center')
  expect(text.content[0].content[0].text).toBe(words)

  // It goes to the side it names, on an A4 page with margins of one inch.
  const right = await read(
    boxOf(
      'position:absolute;margin-left:1pt;width:150pt;height:75pt;mso-position-horizontal:right;mso-position-horizontal-relative:margin',
      '<w10:wrap type="tight"/>'
    )
  )
  expect(right!.shapes[0]).toMatchObject({ x: 402, wrap: 'square' })

  // The words of a table in the box are kept, and those of a box in this one are there once.
  const cell = '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
  const form = (tag: string): string =>
    `<mc:${tag}><w:pict><v:shape><v:textbox><w:txbxContent><w:p><w:r><w:t>inner</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict></mc:${tag}>`
  const inner = `<w:p><w:r><mc:AlternateContent>${form('Choice')}${form('Fallback')}</mc:AlternateContent></w:r></w:p>`
  const full = await read(boxOf('width:150pt;height:75pt', '', cell + inner))
  expect(full!.shapes).toHaveLength(1)
  expect(full!.shapes[0].wrap).toBe('inline')
  expect(
    full!.shapes[0].text.content.map(({ content }) => content.map((part) => part.text))
  ).toEqual([['cell'], ['inner'], [words]])

  // A shape without text is read. Pictures, watermarks, rules and groups stay as they are.
  const style = 'style="position:absolute;width:75pt;height:75pt;rotation:90;flip:x;z-index:-5"'
  const plain = await read(
    pict(`<v:roundrect ${style} arcsize=".25" filled="f" strokecolor="#00f"/>`)
  )
  expect(plain!.shapes).toEqual([
    {
      id: expect.any(String),
      preset: 'roundRect',
      adjust: { adj: 25000 },
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      angle: 90,
      flipH: true,
      wrap: 'behind',
      order: 0,
      stroke: '#0000ff',
      strokeWidth: 1
    }
  ])
  const others = [
    `<v:shape ${style} type="#_x0000_t75"><v:imagedata/></v:shape>`,
    `<v:shape ${style} type="#_x0000_t136"><v:textpath string="DRAFT"/></v:shape>`,
    `<v:rect ${style} o:hr="t"/>`,
    `<v:group ${style}><v:rect ${style}/></v:group>`
  ]
  expect(await read(others.map(pict).join(''))).toBeNull()
})

test('the second form of an exported shape says what the first one says', async ({ page }) => {
  await openWordTools(page)
  const given = {
    id: 'a',
    preset: 'rect',
    x: 96,
    y: 10,
    width: 200,
    height: 100,
    wrap: 'square',
    order: 0,
    fill: '#ff0000',
    stroke: '#000000',
    strokeWidth: 2,
    isTextBox: true,
    text: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A & B' }] }]
    }
  }
  const [first, second] = await page.evaluate(async (shape) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { JSZip, addShapesToDocx, takeWordShapes } = (window as any).word
    const zip = new JSZip()
    zip.file(
      'word/document.xml',
      '<w:document><w:body><w:p><w:r><w:t>DDOCSHAPE0X</w:t></w:r></w:p></w:body></w:document>'
    )
    const file = await addShapesToDocx(await zip.generateAsync({ type: 'uint8array' }), [shape])
    const older = await JSZip.loadAsync(file)
    const body = await older.file('word/document.xml').async('string')
    // What a program that does not know the first form sees.
    older.file(
      'word/document.xml',
      body
        .replace(/<mc:AlternateContent>.*?<mc:Fallback>/g, '')
        .replace(/<\/mc:Fallback><\/mc:AlternateContent>/g, '')
    )
    const both = [file, await older.generateAsync({ type: 'uint8array' })]
    return Promise.all(both.map(async (each) => (await takeWordShapes(each)).shapes[0]))
  }, given)
  expect({ ...second, id: '' }).toEqual({ ...first, id: '' })
  expect(second).toMatchObject({ x: 96, y: 10, width: 200, height: 100, fill: '#ff0000' })
})
