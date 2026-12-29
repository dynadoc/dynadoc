/**
 * What the desktop app guarantees about a document's content, on the web: a
 * document cannot run a script, an expired one stays closed but is not deleted,
 * and no text is lost when the drive and the browser hold two different ones.
 *
 * The documents are written straight to the stub's drive, the way another
 * person or device would have left them.
 */
import type { Editor } from '@tiptap/core'
import type { BrowserContext, Locator, Page } from '@playwright/test'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'
import { strToU8, unzipSync, zipSync } from 'fflate'
import Utils from '../../src/main/utils/Utils'
import { SETTINGS_FILE, STUB_ROOT } from './support/env'
import { test, expect } from './support/fixtures'
import { dashboardHeading, textEditor, uniqueToken } from './support/app'

type Files = Record<string, string | object>

const onDrive = (remote: string): string => path.join(STUB_ROOT, remote)

const PAGE = {
  pagination: { enabled: true, pageHeight: 1123, pageWidth: 794, pageGap: 10, marginTop: 20 }
}
const EXPIRED = {
  ephemeral: {
    enabled: true,
    rules: [{ id: 'r', mode: 'absolute', deadlineAt: '2020-01-01T00:00:00Z' }],
    accessLog: {}
  }
}

function writeDocument(folder: string, files: Files): void {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(onDrive(folder), name)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
  }
}

function filesIn(folder: string): string[] {
  if (!existsSync(onDrive(folder))) return []
  return readdirSync(onDrive(folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
}

/**
 * The stub does not pack documents, the full bridge does. This stands in for
 * it, with the application's own code for the file.
 */
async function packLikeTheBridge(context: BrowserContext, useNewFormat = false): Promise<void> {
  await context.route(/\/api\/ipc\/watch\?/, (route) => route.abort('aborted'))
  await context.route(/\/api\/ipc\/invoke$/, async (route) => {
    let call: { channel?: string; args?: string[] } = {}
    try {
      call = route.request().postDataJSON()
    } catch {
      // not a JSON call
    }
    const [from, to] = call.args ?? []
    if (call.channel === 'ddocify') {
      mkdirSync(path.dirname(onDrive(to)), { recursive: true })
      await Utils.ddocify(null, onDrive(from), onDrive(to), false, { useNewFormat })
    } else if (call.channel === 'unddocify') {
      await Utils.unddocify(null, onDrive(from), onDrive(to))
    } else {
      await route.fallback()
      return
    }
    await route.fulfill({ json: { ok: true, data: to } })
  })
}

/** Opens a document of the drive in a new page of the same browser. */
async function openFromDrive(context: BrowserContext, folder: string): Promise<Page> {
  copyFileSync(path.join(__dirname, 'support', 'settings.seed.json'), SETTINGS_FILE)
  const page = await context.newPage()
  await page.route(/\/drive\/upload$/, (route) =>
    route.fulfill({ json: { path: `${folder}/index.html` } })
  )
  await page.goto('/')
  await expect(dashboardHeading(page)).toBeVisible({ timeout: 120_000 })
  await page.waitForFunction(() => Boolean(localStorage.getItem('ddoc.access_token')))
  const chooser = page.waitForEvent('filechooser')
  await page
    .getByRole('button', { name: /^(Import a file|Open)$/ })
    .first()
    .click()
  await (
    await chooser
  ).setFiles({
    name: 'document.xddoc',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(zipSync({ 'index.html': strToU8('') }))
  })
  return page
}

async function appendText(editor: Locator, text: string): Promise<void> {
  await editor.evaluate((element, added) => {
    const { editor } = element as HTMLElement & { editor: Editor }
    editor.commands.focus('end')
    editor.commands.insertContent(added)
  }, text)
}

const savedText = (folder: string): string =>
  readFileSync(path.join(onDrive(folder), 'index.html'), 'utf8')

test.beforeEach(async ({ context }) => packLikeTheBridge(context))

test('a document cannot run a script', async ({ context, guard }) => {
  guard.allowConsoleError(
    /Content Security Policy/,
    'the header script this test plants is blocked'
  )
  const folder = `home/${uniqueToken()}/script`
  const run = (n: number): string => `<img src="data:," onerror="window.__ran=${n}">`
  writeDocument(folder, {
    'index.html': '<p>start <span data-variable="v1">{v1}</span> end</p>',
    'index.config.json': { pagination: { ...PAGE.pagination, headerLeft: `${run(1)}HEAD` } },
    'vars.json': {
      v1: {
        name: 'v1',
        type: 'richtext',
        aliases: [],
        value: `<b>bold</b>${run(2)}<a href="javascript:window.__ran=3">link</a>`
      }
    }
  })
  const page = await openFromDrive(context, folder)
  const variable = textEditor(page).locator('[data-variable]')
  await expect(variable.locator('b')).toHaveText('bold', { timeout: 60_000 })
  await expect(page.getByText('HEAD').first()).toBeVisible()
  await expect(variable.locator('a[href^="javascript"]')).toHaveCount(0)
  expect(
    await page.evaluate(() => (window as Window & { __ran?: unknown }).__ran ?? null)
  ).toBeNull()
})

for (const [name, config] of [
  ['with a page layout', { ...PAGE, security: EXPIRED }],
  ['without a page layout', { security: EXPIRED }]
] as const) {
  test(`an expired document ${name} stays closed and is not deleted`, async ({
    context,
    guard
  }) => {
    guard.allowConsoleError(/EPHEMERAL_EXPIRED|Error (opening|loading)/, 'the refusal is logged')
    guard.allowStubFailure(
      'fs:readFile',
      /ephemeral-audit\.jsonl$/,
      /^ENOENT/,
      'the first expired document starts the log'
    )
    const folder = `home/${uniqueToken()}/expired`
    writeDocument(folder, { 'index.html': '<p>secret text</p>', 'index.config.json': config })
    const page = await openFromDrive(context, folder)
    await expect(page.getByRole('dialog').filter({ hasText: 'Document expired' })).toBeVisible({
      timeout: 60_000
    })
    await expect(page.getByText('secret text')).toHaveCount(0)
    expect(savedText(folder)).toContain('secret text')
  })
}

test('a newer text on the drive is shown, and the unsaved one is kept', async ({ context }) => {
  const folder = `home/${uniqueToken()}/shared`
  const uuid = crypto.randomUUID()
  const write = (text: string): void =>
    writeDocument(folder, {
      'index.html': `<p>${text}</p>`,
      'index.config.json': PAGE,
      'index.info.json': { uuid }
    })
  write('my text')
  let page = await openFromDrive(context, folder)
  await expect(textEditor(page)).toContainText('my text', { timeout: 60_000 })
  await appendText(textEditor(page), ' and my edit')
  await expect.poll(() => savedText(folder), { timeout: 30_000 }).toContain('and my edit')
  await page.close()

  page = await openFromDrive(context, folder)
  await expect(textEditor(page)).toContainText('my text and my edit', { timeout: 60_000 })
  await page.close()

  write('text of a colleague')
  page = await openFromDrive(context, folder)
  await expect(textEditor(page)).toContainText('text of a colleague', { timeout: 60_000 })
  await expect(textEditor(page)).not.toContainText('my edit')
  await appendText(textEditor(page), ', continued')
  await expect.poll(() => savedText(folder), { timeout: 30_000 }).toContain('colleague, continued')
  const versions = filesIn(`cache/snapshots/${uuid}`).filter((file) => file.endsWith('.html'))
  expect(versions.map((file) => readFileSync(file, 'utf8'))).toEqual([
    expect.stringContaining('my text and my edit')
  ])
})

for (const format of ['first', 'new'] as const) {
  test(`a version in the ${format} format holds the whole document and can be restored`, async ({
    context
  }) => {
    if (format === 'new') await packLikeTheBridge(context, true)
    const folder = `home/${uniqueToken()}/versions`
    const uuid = crypto.randomUUID()
    // Not valid UTF-8: a copy made as text would damage it.
    const image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x00, 0x80])
    writeDocument(folder, {
      'index.html': '<p>first text</p>',
      'index.config.json': PAGE,
      'index.info.json': { uuid },
      'projects/a.html': '<p>chapter</p>'
    })
    writeFileSync(path.join(onDrive(folder), 'image.png'), image)
    const page = await openFromDrive(context, folder)
    await expect(textEditor(page)).toContainText('first text', { timeout: 60_000 })

    await page.getByRole('button', { name: 'Show left sidebar' }).click()
    await page.getByRole('button', { name: 'Source Control' }).click()
    await page.getByRole('button', { name: 'File Manager', exact: true }).click()
    await page.getByTitle('Create Snapshot Now').click()
    const restore = page.locator('#versionControl-pane').getByRole('button', { name: 'Restore' })
    await expect(restore).toHaveCount(1)
    const [archive] = filesIn(`cache/snapshots/${uuid}`).filter((file) => file.endsWith('.xddoc'))
    const names = Object.keys(unzipSync(new Uint8Array(readFileSync(archive))))
    expect(names.includes('tree.json')).toBe(format === 'new')
    const unpacked = `cache/check/${uuid}`
    await Utils.unddocify(null, archive, onDrive(unpacked))
    expect(readFileSync(path.join(onDrive(unpacked), 'projects/a.html'), 'utf8')).toContain(
      'chapter'
    )
    expect(readFileSync(path.join(onDrive(unpacked), 'image.png')).equals(image)).toBe(true)

    await appendText(textEditor(page), ' with a mistake')
    await expect.poll(() => savedText(folder), { timeout: 30_000 }).toContain('mistake')
    await restore.click()
    await expect(textEditor(page)).toHaveText('first text', { timeout: 60_000 })
    await expect.poll(() => savedText(folder)).not.toContain('mistake')
    expect(readFileSync(path.join(onDrive(folder), 'image.png')).equals(image)).toBe(true)
    // What was replaced can be brought back the same way.
    await expect(restore).toHaveCount(2)
  })
}

test('a file has a history, and an earlier text of it can be restored', async ({ context }) => {
  const folder = `home/${uniqueToken()}/history`
  writeDocument(folder, {
    'index.html': '<p>first text</p>',
    'index.config.json': PAGE,
    'index.info.json': { uuid: crypto.randomUUID() }
  })
  const page = await openFromDrive(context, folder)
  await expect(textEditor(page)).toContainText('first text', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Show left sidebar' }).click()
  await page.getByRole('button', { name: 'Source Control' }).click()
  const panel = page.locator('#versionControl-pane')
  const record = async (): Promise<void> => {
    await panel.getByTitle('Sync to cloud').click()
    await expect(page.getByText(/^Synced [1-9]/)).toBeVisible()
    await page.getByRole('button', { name: 'OK', exact: true }).last().click()
  }

  await record()
  await panel.getByRole('button', { name: /index\.html/ }).click()
  const versions = panel.getByRole('button', { name: 'Merge snapshot' })
  await expect(versions).toHaveCount(1)

  await appendText(textEditor(page), ' with a mistake')
  await record()
  await expect(versions).toHaveCount(2)

  await versions.first().click()
  await page.getByRole('button', { name: 'Apply', exact: true }).last().click()
  await expect(textEditor(page)).toHaveText('first text', { timeout: 60_000 })
  await expect.poll(() => savedText(folder)).not.toContain('mistake')
})
