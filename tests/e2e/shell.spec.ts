/**
 * The web shell boots against the stub: the dashboard shows, nobody is asked
 * to sign in, nothing throws. The guard (support/fixtures.ts) fails the test
 * on any page error, unexpected console error or failed stub call.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { SETTINGS_FILE, STUB_ROOT } from './support/env'
import { test, expect } from './support/fixtures'
import {
  createFromDashboard,
  dashboardHeading,
  expectOpenDocumentPersisted,
  openApp,
  savedOpenDocumentsText,
  textEditor,
  uniqueToken,
  type DocumentKind
} from './support/app'
import type { Locator } from '@playwright/test'

test('the app loads against the stub and shows the dashboard', async ({ page }) => {
  await openApp(page, { firstVisitOnly: true })
  await expect(dashboardHeading(page)).toBeVisible()
  for (const kind of ['Document', 'Spreadsheet', 'Presentation', 'Design']) {
    await expect(page.getByRole('button', { name: kind, exact: true }).first()).toBeVisible()
  }
  // The session comes from the stub: a local user, not the guest mode that
  // never reaches the stub at all.
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('ddoc.access_token')))
    .toBeTruthy()
})

test('a returning user sees the dashboard again after a reload', async ({ page }) => {
  await openApp(page)
  await expect(dashboardHeading(page)).toBeVisible()
})

test('the home rail expands to show its labels and stays expanded', async ({ page, guard }) => {
  await openApp(page, { firstVisitOnly: true })
  await page.waitForFunction(() => Boolean(localStorage.getItem('ddoc.access_token')))
  const rail = page.locator('#home-rail')
  const toggle = rail.getByRole('button', { name: 'Navigation Pane' })
  const home = rail.getByRole('button', { name: 'Home', exact: true })
  const fileManager = rail.getByRole('button', { name: 'Open file manager' })
  const boxOf = async (target: Locator): Promise<{ x: number; width: number; height: number }> => {
    const box = await target.boundingBox()
    if (!box) throw new Error('the element has no box')
    return box
  }
  const railWidth = async (): Promise<number> => Math.round((await boxOf(rail)).width)
  // Where the content starts, counted from the rail's left edge.
  const contentStart = async (): Promise<number> =>
    Math.round((await boxOf(page.getByRole('main'))).x - (await boxOf(rail)).x)
  // The centre, not the edge: the glyph is narrower until the icon font loads.
  const iconCentre = async (): Promise<number> => {
    const box = await boxOf(home.locator('i'))
    return box.x + box.width / 2
  }

  // Collapsed by default: icons only, the label is a tooltip.
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(await railWidth()).toBe(68)
  expect(await contentStart()).toBe(68)
  await expect(rail.getByText('Home', { exact: true })).toHaveCount(0)
  await expect(home).toHaveAttribute('title', 'Home')
  const collapsedIconCentre = await iconCentre()

  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  for (const label of ['Home', 'New', 'Recent', 'Starred', 'Shared', 'Cloud Documents']) {
    await expect(rail.getByText(label, { exact: true })).toBeVisible()
  }
  await expect(rail.getByText('Open file manager')).toBeVisible()
  expect(await railWidth()).toBe(232)
  // The icons stay where they were; the content makes room.
  expect(Math.abs((await iconCentre()) - collapsedIconCentre)).toBeLessThan(1)
  expect(await contentStart()).toBe(232)

  // A reload drops the body of a refusal the guard is still reading.
  await guard.settle()
  await page.reload()
  await expect(dashboardHeading(page)).toBeVisible({ timeout: 120_000 })
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(rail.getByText('Home', { exact: true })).toBeVisible()

  // On a narrow window the rail is a bar under the content, as in an app for phones.
  await page.setViewportSize({ width: 600, height: 900 })
  await expect.poll(contentStart).toBe(0)
  await expect.poll(railWidth).toBe(600)
  const bar = (await rail.boundingBox())!
  expect(Math.round(bar.y + bar.height)).toBe(900)

  // In a low window (a phone in landscape) the rail scrolls: no button shrinks.
  await page.setViewportSize({ width: 844, height: 390 })
  for (const expanded of ['true', 'false']) {
    await expect(toggle).toHaveAttribute('aria-expanded', expanded)
    await expect.poll(contentStart).toBe(68)
    for (const button of await rail.getByRole('button').all()) {
      await button.scrollIntoViewIfNeeded()
      await expect(button).toBeInViewport({ ratio: 1 })
      expect((await boxOf(button)).height).toBe(44)
    }
    await expect(fileManager).toBeInViewport({ ratio: 1 })
    if (expanded === 'true') await toggle.click()
  }
  expect(await railWidth()).toBe(68)
  await expect(rail.getByText('Home', { exact: true })).toHaveCount(0)
})

test('a document created on the very first visit stays open', async ({ page }) => {
  await openApp(page, { firstVisitOnly: true })
  await createFromDashboard(page, 'Document')
  const editor = textEditor(page)
  await expect(editor).toBeVisible({ timeout: 60_000 })

  // The session arrives on the first visit without a reload, which switches the
  // persisted stores from localStorage to the settings backend. Wait for that
  // switch to persist the open-document list, then confirm the document did not
  // close behind it (the regression dropped it from an empty re-read).
  await expectOpenDocumentPersisted()
  await expect(editor).toBeVisible()
})

test('the signed-out open-document list never leaks into a fresh account', async ({ page }) => {
  const guestMarker = `guestleftover${uniqueToken()}`
  // What a visitor leaves behind before signing in: an open-document list saved
  // in localStorage while no session exists. The key and shape match what the
  // web client persists for open documents (ddoc.store:<fileName>, a
  // DocumentEditorModel list). addInitScript runs before any app code, so the
  // stores load this on the first visit, exactly as a real guest's would.
  const seed = [
    {
      uuid: guestMarker,
      isActive: false,
      document: {
        uuid: guestMarker,
        path: `/drive/home/${guestMarker}/${guestMarker}/index.html`,
        name: guestMarker,
        extension: '.html',
        openMode: 'read',
        info: {},
        config: {}
      }
    }
  ]
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
    'ddoc.store:/drive/documentEditors.store.json',
    JSON.stringify(seed)
  ] as const)

  await openApp(page, { firstVisitOnly: true })
  await createFromDashboard(page, 'Document')
  await expect(textEditor(page)).toBeVisible({ timeout: 60_000 })

  // The session arrived and the stores switched to the settings backend. The
  // list saved there must hold the just-created document (non-empty) and carry
  // nothing from the signed-out session: writing the guest list into the
  // account is the leak the backend switch exists to prevent.
  await expectOpenDocumentPersisted()
  await expect
    .poll(savedOpenDocumentsText, {
      message: 'the signed-out document did not leak into the account',
      timeout: 30_000
    })
    .not.toContain(guestMarker)
})

for (const kind of ['Document', 'Spreadsheet', 'Presentation', 'Design'] as DocumentKind[]) {
  test(`a new ${kind} reads its config and info files in its own folder only`, async ({
    page,
    guard
  }) => {
    const sidecarPaths = (): string[] =>
      guard.stubCalls.map((call) => call.arg).filter((arg) => /\.(config|info)\.json$/.test(arg))
    const driveCalls = (): number =>
      guard.stubCalls.filter((call) => call.channel.startsWith('fs:')).length
    // Not 'networkidle': a sheet keeps retrying its collaboration service.
    const driveIsQuiet = async (): Promise<void> => {
      let before = -1
      await expect
        .poll(
          () => {
            const quiet = driveCalls() === before
            before = driveCalls()
            return quiet
          },
          { message: 'the drive calls settle', timeout: 60_000, intervals: [3_000] }
        )
        .toBe(true)
    }
    const editorTab = page.locator('#app-body-wrapper').getByText('New Document').first()

    await openApp(page)
    await createFromDashboard(page, kind)
    await expect(editorTab).toBeVisible({ timeout: 60_000 })
    await expectOpenDocumentPersisted()

    // The document comes back after a reload. Quiet first: a reload cuts the
    // calls in flight, and the guard then cannot read their answers.
    await driveIsQuiet()
    await page.reload()
    await expect(editorTab).toBeVisible({ timeout: 120_000 })
    await expect(page.getByText("We couldn't find this document")).toHaveCount(0)
    await driveIsQuiet()

    expect(sidecarPaths()).toContainEqual(
      expect.stringMatching(/^home\/[^/]+\/New Document\/index\.config\.json$/)
    )
    expect(sidecarPaths().filter((arg) => !/^home\/[^/]+\/New Document\//.test(arg))).toEqual([])
  })
}

test('the dashboard shows the expiry a document has in its own folder, and opening it reads that anew', async ({
  page,
  guard
}) => {
  const name = `Expiring ${uniqueToken()}`
  const folder = `home/${randomUUID()}/${name}`
  const onDisk = path.join(STUB_ROOT, folder)
  mkdirSync(onDisk, { recursive: true })
  writeFileSync(path.join(onDisk, 'index.html'), '<p>Expires</p>')
  writeFileSync(path.join(onDisk, 'index.info.json'), '{}')
  const configFile = path.join(onDisk, 'index.config.json')
  const expiresIn = (hours: number): string => {
    const deadlineAt = new Date(Date.now() + hours * 3_600_000).toISOString()
    const rules = [{ id: 'r1', enabled: true, mode: 'absolute', deadlineAt }]
    const security = { ephemeral: { enabled: true, rules } }
    writeFileSync(configFile, JSON.stringify({ pagination: {}, security }))
    return deadlineAt
  }
  expiresIn(50)
  const settings = JSON.parse(readFileSync(SETTINGS_FILE, 'utf8'))
  settings['ui:/drive/ui/ui__recentDocuments.json'] = [
    { id: name, name, path: `${folder}/index.html`, openedAt: new Date().toISOString() }
  ]
  writeFileSync(SETTINGS_FILE, JSON.stringify(settings))

  await openApp(page)
  await expect(page.getByRole('heading', { name: 'To review' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(/^Expires in\s+2d \dh$/).first()).toBeVisible()
  // Its configuration, then its info file since it has an expiry, and nothing
  // else: the dashboard asks this for every recent document.
  const badgeCalls = guard.stubCalls.filter((call) => call.arg.startsWith(folder))
  expect(
    new Set(badgeCalls.map((call) => `${call.channel} ${path.posix.basename(call.arg)}`))
  ).toEqual(new Set(['fs:readFile index.config.json', 'fs:readFile index.info.json']))

  // The deadline is moved on another device while the dashboard stays open.
  // Opening writes the configuration back, with the access it logs: that must
  // be the new one, not the copy the badge was made from.
  const later = expiresIn(200)
  await page.getByRole('button', { name }).first().click()
  await expect(textEditor(page)).toBeVisible({ timeout: 60_000 })
  const ephemeral = (): { accessLog?: object; rules?: Array<{ deadlineAt?: string }> } =>
    JSON.parse(readFileSync(configFile, 'utf8')).security.ephemeral
  await expect
    .poll(() => Object.keys(ephemeral().accessLog ?? {}).length, { timeout: 30_000 })
    .toBeGreaterThan(0)
  expect(ephemeral().rules?.[0]?.deadlineAt).toBe(later)
})
