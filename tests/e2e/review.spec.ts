/**
 * Reviewing a text with others: tracked changes, comments and versions, from
 * the ribbon, the side panel, the right-click menu and the text itself.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import type { Locator, Page } from '@playwright/test'
import { STUB_ROOT } from './support/env'
import { test, expect } from './support/fixtures'
import {
  expectOpenDocumentPersisted,
  expectSavedToDisk,
  newTextDocument,
  openApp,
  textEditor,
  typeKeys,
  uniqueToken
} from './support/app'

type TextNode = { isText: boolean; text?: string }
type WithEditor = HTMLElement & {
  editor: {
    commands: { setContent: (html: string) => boolean }
    state: { doc: { descendants: (f: (node: TextNode, pos: number) => void) => void } }
    chain: () => WithEditor['editor']['chained']
    chained: {
      toggleBold: () => WithEditor['editor']['chained']
      focus: () => WithEditor['editor']['chained']
      setTextSelection: (at: { from: number; to: number }) => WithEditor['editor']['chained']
      run: () => boolean
    }
  }
}

const write = (editor: Locator, html: string): Promise<unknown> =>
  editor.evaluate((dom, source) => (dom as WithEditor).editor.commands.setContent(source), html)

/**
 * Selects a text, or puts the cursor after it. The editor takes the keyboard a
 * frame later: what is typed before that would go to the last button clicked.
 */
async function select(editor: Locator, text: string, isAfter = false): Promise<void> {
  await editor.evaluate(
    (dom, [wanted, after]) => {
      const { editor: tiptap } = dom as WithEditor
      let from = -1
      tiptap.state.doc.descendants((node, pos) => {
        const at = node.isText ? (node.text ?? '').indexOf(wanted as string) : -1
        if (from < 0 && at >= 0) from = pos + at
      })
      if (from < 0) throw new Error(`"${wanted}" is not in the document`)
      const to = from + (wanted as string).length
      return tiptap
        .chain()
        .focus()
        .setTextSelection({ from: after ? to : from, to })
        .run()
    },
    [text, isAfter] as const
  )
  await expect(editor).toBeFocused()
}

const bold = (editor: Locator): Promise<unknown> =>
  editor.evaluate((dom) => (dom as WithEditor).editor.chain().focus().toggleBold().run())

async function openTab(page: Page, name = 'Review'): Promise<void> {
  await page
    .locator('.ribbon-tab-list > button')
    .filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) })
    .click()
}

const tool = (page: Page, name: string): Locator =>
  page.locator('.ribbon-body').getByText(name, { exact: true }).first()
const split = (page: Page, name: string, part: 'main' | 'more' = 'main'): Locator =>
  page.locator('.ribbon-body .rb-split').filter({ hasText: name }).locator(`.rb-${part}`)
const pane = (page: Page): Locator => page.locator('.review-pane')
const paneTab = (page: Page, name: string): Locator =>
  pane(page).getByRole('tab', { name: new RegExp(`^${name}`) })

/** The paragraphs as they are read: +added+ and -deleted-. */
const reading = (editor: Locator): Promise<string[]> =>
  editor.evaluate((dom) =>
    [...dom.querySelectorAll('p, h1, h2')].map((block) => {
      const copy = block.cloneNode(true) as HTMLElement
      copy
        .querySelectorAll('ins[data-change]')
        .forEach((one) => one.replaceWith(`+${one.textContent}+`))
      copy
        .querySelectorAll('del[data-change]')
        .forEach((one) => one.replaceWith(`-${one.textContent}-`))
      return copy.textContent ?? ''
    })
  )

async function startTracking(page: Page, editor: Locator, html: string): Promise<void> {
  await write(editor, html)
  await openTab(page)
  await tool(page, 'Track Changes').click()
  await expect(page.getByRole('button', { name: /Suggesting/ }).first()).toBeVisible()
}

test('what is typed, deleted and formatted is tracked, and each change is settled', async ({
  page
}) => {
  const editor = await newTextDocument(page)
  await startTracking(page, editor, '<p>The cat sleeps on the mat.</p><p>Second part here.</p>')

  await select(editor, 'The ', true)
  await typeKeys(page, 'big ')
  await select(editor, 'sleeps')
  await typeKeys(page, 'rests')
  await select(editor, 'mat', true)
  for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace')
  await expect
    .poll(() => reading(editor))
    .toEqual(['The +big +cat -sleeps-+rests+ on the -mat-.', 'Second part here.'])
  await select(editor, 'Second')
  await bold(editor)
  await select(editor, 'part', true)
  await page.keyboard.press('Enter')
  await expect(editor.locator('.review-break-insert')).toHaveCount(1)

  await tool(page, 'Review Pane').click()
  await expect(pane(page).locator('.review-item')).toHaveCount(6)
  await expect(paneTab(page, 'Changes')).toContainText('6')
  await pane(page).getByLabel('Kind of change').selectOption('format')
  await expect(pane(page).locator('.review-item')).toHaveCount(1)
  await expect(pane(page).locator('.review-item')).toContainText('Bold')
  await pane(page).locator('.review-item').getByRole('button', { name: 'Reject' }).click()
  await expect(editor.getByText('Second')).toHaveCSS('font-weight', '400')
  await pane(page).getByLabel('Kind of change').selectOption('')
  await expect(pane(page).locator('.review-item')).toHaveCount(5)

  // From the text: the window that opens over a change.
  await editor.locator('ins', { hasText: 'big' }).hover()
  await page.locator('.covered-popover').getByRole('button', { name: 'Accept' }).click()
  await expect.poll(() => reading(editor)).toContain('The big cat -sleeps-+rests+ on the -mat-.')

  // From the right-click menu.
  await select(editor, 'rests', true)
  await editor.locator('ins', { hasText: 'rests' }).click({ button: 'right' })
  await page.getByText('Accept this change', { exact: true }).click()
  await expect.poll(() => reading(editor)).toContain('The big cat -sleeps-rests on the -mat-.')

  // From the ribbon: the change at the cursor, then the next one is selected.
  await select(editor, 'sleeps', true)
  await split(page, 'Accept').click()
  await expect.poll(() => reading(editor)).toContain('The big cat rests on the -mat-.')
  await split(page, 'Reject').click()
  await expect.poll(() => reading(editor)).toContain('The big cat rests on the mat.')

  await pane(page).getByRole('button', { name: 'Reject all' }).click()
  await expect
    .poll(() => reading(editor))
    .toEqual(['The big cat rests on the mat.', 'Second part here.'])
  await page.keyboard.press('ControlOrMeta+z')
  await expect(editor.locator('.review-break-insert')).toHaveCount(1)
})

test('changes are shown in four ways, and kept with the document', async ({ page }) => {
  const editor = await newTextDocument(page)
  const [added, gone] = [uniqueToken(), uniqueToken()]
  await startTracking(page, editor, `<p>Start ${gone} end</p>`)
  await select(editor, gone)
  await typeKeys(page, added)
  await select(editor, 'end')
  await bold(editor)
  const inserted = editor.locator('ins', { hasText: added })
  const deleted = editor.locator('del', { hasText: gone })

  const show = async (name: string): Promise<void> => {
    await split(page, 'Show', 'more').click()
    await page.getByText(name, { exact: true }).last().click()
  }
  await show('Final text only')
  await expect(deleted).toBeHidden()
  await expect(inserted).toBeVisible()
  await expect(inserted).toHaveCSS('text-decoration-line', 'none')
  await show('Text from before')
  await expect(deleted).toBeVisible()
  await expect(inserted).toBeHidden()
  await show('Final text, with a line in the margin')
  await expect(deleted).toBeHidden()

  await expectSavedToDisk(added)
  await expectSavedToDisk('data-change="format"')
  await expectOpenDocumentPersisted()
  await page.waitForTimeout(1500)
  await page.reload()
  const again = textEditor(page)
  await expect(again.locator('ins', { hasText: added })).toBeVisible({ timeout: 60_000 })
  await expect(again.locator('del', { hasText: gone })).toBeHidden()
  await expect(again.locator('[data-change="format"]', { hasText: 'end' })).toHaveCount(1)
  await openTab(page)
  await show('All changes')
  await expect(again.locator('del', { hasText: gone })).toBeVisible()
  await expect(again.locator('ins', { hasText: added })).toHaveCSS(
    'text-decoration-line',
    'underline'
  )
  await expect(page.getByRole('button', { name: /Suggesting/ }).first()).toBeVisible()
  await split(page, 'Reject', 'more').click()
  await page.getByText('Reject all', { exact: true }).last().click()
  await expect.poll(() => reading(again)).toEqual([`Start ${gone} end`])
  await expect(again.getByText('end')).toHaveCSS('font-weight', '400')
})

test('a comment is written, answered, resolved and deleted', async ({ page }) => {
  const editor = await newTextDocument(page)
  const word = uniqueToken()
  await write(editor, `<p>The ${word} of the plan.</p><p>Other words.</p>`)
  await openTab(page)
  await select(editor, word)
  await split(page, 'New Comment').click()
  const popover = page.locator('.covered-popover')
  await popover.getByRole('textbox').fill('Which one?')
  await popover.getByRole('button', { name: 'Comment', exact: true }).click()
  const card = page.locator('.comment-card')
  await expect(card).toContainText('Which one?')
  await expect(editor.locator('.word-comment-highlight')).toHaveText(word)
  // What is typed next goes after the text, and is not part of the comment.
  await typeKeys(page, 's')
  await expect(editor.locator('.word-comment-highlight')).toHaveText(word)

  // The whole card is in the window.
  const box = await card.boundingBox()
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width)

  await card.click()
  await card.getByRole('button', { name: 'Reply' }).click()
  await card.getByRole('textbox').fill('The first')
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(card).toContainText('The first')
  await card.getByRole('button', { name: 'Edit' }).first().click()
  await card.getByRole('textbox').fill('Which of them?')
  await card.getByRole('button', { name: 'Save' }).click()
  await expect(card).toContainText('Which of them?')
  await expect(card).not.toContainText('Which one?')

  // A second one, at the cursor and from the keyboard of the menu.
  await select(editor, 'Other', true)
  await split(page, 'New Comment').click()
  await popover.getByRole('textbox').fill('About a word')
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(card).toHaveCount(2)
  await expect(editor.locator('.word-comment-highlight').last()).toHaveText('Other')

  await tool(page, 'Review Pane').click()
  await paneTab(page, 'Comments').click()
  const items = pane(page).locator('.review-item')
  await expect(items).toHaveCount(2)
  await items.first().locator('.go').click()
  await items.first().getByRole('button', { name: 'Resolve' }).click()
  await expect(editor.locator('.word-comment-resolved')).toHaveText(word)
  await pane(page).getByLabel('Hide the resolved ones').check()
  await expect(items).toHaveCount(1)
  await expect(card).toHaveCount(1)
  await pane(page).getByLabel('Hide the resolved ones').uncheck()

  await expectSavedToDisk('Which of them?')
  await expectOpenDocumentPersisted()
  await page.waitForTimeout(1500)
  await page.reload()
  const again = textEditor(page)
  await expect(again.locator('.word-comment-resolved')).toHaveText(word, { timeout: 60_000 })
  await expect(card.first()).toContainText('1 reply')
  await openTab(page)
  await split(page, 'Delete', 'more').click()
  await page.getByText('Delete the resolved ones', { exact: true }).click()
  await expect(card).toHaveCount(1)
  await select(again, 'Oth', true)
  await split(page, 'Delete').click()
  await expect(card).toHaveCount(0)
  await expect(again.locator('.word-comment-highlight')).toHaveCount(0)
})

test('a comment of a Word file is read with its signs, and its text is only text', async ({
  page
}) => {
  const editor = await newTextDocument(page)
  // The converter writes the signs as entities, twice.
  const encode = (text: string): string =>
    text.replace(/[&<>"'\u00a0-\u00ff]/g, (sign) => `&#${sign.charCodeAt(0)};`)
  const text = `Né "à" l'été <b>&amp;</b>`
  const thread = JSON.stringify([{ id: '1', author: 'Ana', text, date: '2026-12-01' }])
  await write(
    editor,
    `<p>The <span data-word-comment-id="c" data-word-comment-author="Ana" data-word-comment-thread="${encode(encode(thread))}">cat</span>.</p>`
  )
  await expect(page.locator('.comment-card')).toContainText(text)
})

test('another version is compared, and its differences are tracked changes', async ({ page }) => {
  // The stub keeps no uploaded file by itself.
  await page.route(/\/fs\/(public\/)?upload\?/, async (route) => {
    const remote = new URL(route.request().url()).searchParams.get('path') || ''
    const file = path.join(STUB_ROOT, remote)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(
      file,
      '<html><body><p>The dog sleeps on the mat.</p><p>Last one.</p><p>A new end.</p></body></html>'
    )
    await route.fulfill({ json: { path: remote } })
  })
  const editor = await newTextDocument(page)
  await write(editor, '<p>The cat sleeps on the mat.</p><p>Gone paragraph.</p><p>Last one.</p>')
  await openTab(page)
  const chooser = page.waitForEvent('filechooser')
  await tool(page, 'Compare').click()
  await (
    await chooser
  ).setFiles({
    name: 'version-2.html',
    mimeType: 'text/html',
    buffer: Buffer.from('version')
  })
  await expect
    .poll(() => reading(editor), { timeout: 40_000 })
    .toEqual([
      'The -cat-+dog+ sleeps on the mat.',
      '-Gone paragraph.-',
      'Last one.',
      '+A new end.+'
    ])
  await expect(pane(page).locator('.review-item').first()).toContainText('version-2')
  await pane(page).getByRole('button', { name: 'Accept all' }).click()
  await expect
    .poll(() => reading(editor))
    .toEqual(['The dog sleeps on the mat.', 'Last one.', 'A new end.'])
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  await expect
    .poll(() => reading(editor))
    .toEqual(['The cat sleeps on the mat.', 'Gone paragraph.', 'Last one.'])
})

test('suggestions only: every edit is tracked, and none can be settled', async ({ page }) => {
  const editor = await newTextDocument(page)
  await write(editor, '<p>Agreed text.</p>')
  await openTab(page, 'Dynadoc')
  await tool(page, 'Restrict Editing').click()
  const protection = page.locator('[data-pane="protection"]')
  await protection
    .getByRole('radio', { name: /Track|Suggest|change/i })
    .first()
    .click()
  await protection.getByLabel('Password to change it (optional)').fill('owner')
  await protection.getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByText('Suggestions only').first()).toBeVisible()
  await expect(protection.getByText('Changing it asks for the password.')).toBeVisible()
  await select(editor, 'Agreed', true)
  await typeKeys(page, ' new')
  await expect.poll(() => reading(editor)).toEqual(['Agreed+ new+ text.'])
  await openTab(page)
  await split(page, 'Accept').click()
  await expect.poll(() => reading(editor)).toEqual(['Agreed+ new+ text.'])
  await tool(page, 'Track Changes').click()
  await select(editor, 'text', true)
  await typeKeys(page, 's')
  await expect.poll(() => reading(editor)).toEqual(['Agreed+ new+ text+s+.'])
})

const SIGNS: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }
const plain = (text: string): string => text.replace(/[&<>]/g, (sign) => SIGNS[sign])

test('a Word file gets the changes and the comments', async ({ page }) => {
  // In place of the converter: each paragraph becomes one of Word.
  await page.route(/\/api\/document\/convert$/, async (route) => {
    const sent = route.request().postDataBuffer()?.toString('utf8') ?? ''
    const body = [...sent.matchAll(/<p[\s>].*?<\/p>/gs)]
      .map(([block]) =>
        block
          .split(/<[^>]*>/)
          .join('')
          .replaceAll('&nbsp;', ' ')
      )
      .map((text) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`)
    const zip = new JSZip()
      .file(
        'word/document.xml',
        `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join('')}</w:body></w:document>`
      )
      .file('[Content_Types].xml', '<Types></Types>')
    const files = [{ path: 'a.docx', data: await zip.generateAsync({ type: 'base64' }) }]
    await route.fulfill({ json: { ok: true, data: 'a.docx', files } })
  })
  const editor = await newTextDocument(page)
  await startTracking(page, editor, '<p>The cat sleeps here.</p><p>Second part.</p>')
  await select(editor, 'sleeps')
  await typeKeys(page, 'rests')
  await select(editor, 'here')
  await bold(editor)
  await select(editor, 'Second', true)
  await page.keyboard.press('Enter')
  await select(editor, 'cat')
  await split(page, 'New Comment').click()
  await page.locator('.covered-popover').getByRole('textbox').fill('Which cat?')
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(page.locator('.comment-card')).toHaveCount(1)

  const download = page.waitForEvent('download')
  await page.locator('button:has(i.ph-file-doc)').first().click()
  const zip = await JSZip.loadAsync(readFileSync((await (await download).path())!))
  const body = (await zip.file('word/document.xml')!.async('string')).replace(
    / xmlns:\w+="[^"]*"/g,
    ''
  )
  expect(body).not.toContain('DDOCREV')
  const by = 'w:author="Local stub user" w:date="[^"]+"'
  expect(body).toMatch(
    new RegExp(`<w:ins w:id="\\d+" ${by}><w:r><w:t[^>]*>rests</w:t></w:r></w:ins>`)
  )
  expect(body).toMatch(
    new RegExp(`<w:del w:id="\\d+" ${by}><w:r><w:delText[^>]*>sleeps</w:delText></w:r></w:del>`)
  )
  expect(body).toMatch(
    new RegExp(
      `<w:rPr><w:rPrChange w:id="\\d+" ${by}><w:rPr>.*?</w:rPr></w:rPrChange></w:rPr><w:t[^>]*>here<`
    )
  )
  expect(body).toMatch(
    new RegExp(`<w:pPr><w:rPr><w:ins w:id="\\d+" ${by}/></w:rPr></w:pPr><w:r><w:t[^>]*>Second<`)
  )
  expect(body).toMatch(
    /<w:commentRangeStart w:id="0"\/><w:r><w:t[^>]*>cat<\/w:t><\/w:r><w:commentRangeEnd w:id="0"\/>/
  )
  expect(await zip.file('word/comments.xml')!.async('string')).toContain('Which cat?')
})

test('a Word file opens with its changes', async ({ page }) => {
  const name = uniqueToken()
  const by = 'w:author="Ana" w:date="2026-12-01T10:00:00Z"'
  const word = (text: string, looks = '', tag = 't'): string =>
    `<w:r><w:rPr>${looks}</w:rPr><w:${tag} xml:space="preserve">${text}</w:${tag}></w:r>`
  const source = await new JSZip()
    .file(
      'word/document.xml',
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:rPr><w:ins w:id="5" ${by}/></w:rPr></w:pPr>${word(`${name} `)}<w:ins w:id="1" ${by}>${word('big ')}</w:ins>${word('cat')}<w:del w:id="2" ${by}>${word(' sleeps', '', 'delText')}</w:del></w:p><w:p>${word('bold', `<w:b/><w:rPrChange w:id="3" ${by}><w:rPr/></w:rPrChange>`)}</w:p></w:body></w:document>`
    )
    .generateAsync({ type: 'nodebuffer' })
  await page.route(/\/fs\/(public\/)?upload\?/, async (route) => {
    const remote = new URL(route.request().url()).searchParams.get('path') || ''
    const file = path.join(STUB_ROOT, remote)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, source)
    await route.fulfill({ json: { path: remote } })
  })
  await page.route(/\/api\/document\/convert$/, async (route) => {
    const sent = route.request().postDataBuffer()!
    const zip = await JSZip.loadAsync(sent.subarray(sent.indexOf('PK\u0003\u0004')))
    const xml = await zip.file('word/document.xml')!.async('string')
    const html = [...xml.matchAll(/<w:p[ >].*?<\/w:p>/gs)].map(([block]) => {
      const runs = [...block.matchAll(/<w:r[ >].*?<\/w:r>/gs)].map(([run]) => {
        const text = [...run.matchAll(/<w:t[ >][^<]*|<w:t>[^<]*/g)].map(([one]) =>
          one.replace(/^[^>]*>/, '')
        )
        return `<span style="font-weight: ${run.includes('<w:b') ? 'bold' : 'normal'}">${plain(text.join(''))}</span>`
      })
      return `<p>${runs.join('')}</p>`
    })
    const page = `<html><head><title></title></head><body><div>${html.join('')}</div></body></html>`
    const files = [{ path: 'index.html', data: Buffer.from(page).toString('base64') }]
    await route.fulfill({ json: { ok: true, data: 'index.html', files } })
  })
  await openApp(page)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^(Import a file|Open)$/ }).click()
  await (
    await chooser
  ).setFiles({
    name: `${name}.docx`,
    mimeType: 'application/octet-stream',
    buffer: source
  })
  const editor = textEditor(page)
  await expect(editor).toContainText(name, { timeout: 60_000 })
  await expect
    .poll(async () => (await reading(editor)).filter(Boolean))
    .toEqual([`${name} +big +cat- sleeps-`, 'bold'])
  await expect(editor.locator('.review-break-insert')).toHaveCount(1)
  await openTab(page)
  await tool(page, 'Review Pane').click()
  await expect(pane(page).locator('.review-item')).toHaveCount(4)
  await expect(pane(page).locator('.review-item').first()).toContainText('Ana')
  await pane(page).getByRole('button', { name: 'Reject all' }).click()
  await expect
    .poll(async () => (await reading(editor)).filter(Boolean))
    .toEqual([`${name} cat sleepsbold`])
  await expect(editor.getByText('bold')).toHaveCSS('font-weight', '400')
})
