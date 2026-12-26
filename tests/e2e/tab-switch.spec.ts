/**
 * A background save leaves the tabs as the user put them (dynadoc#171).
 *
 * The web build saves a document two seconds after a change. The save put the
 * document back in the list of open documents as it was when the save began: a
 * tab left during the save came back in front, a tab closed during it opened
 * again. On a fast network the save is short and this showed as a tab click
 * that sometimes did nothing.
 *
 * Each test holds the save on the network, so the order is always the bad one.
 */
import type { Page } from '@playwright/test'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { test, expect } from './support/fixtures'
import {
  createFromDashboard,
  documentTabs,
  newTextDocument,
  switchToTab,
  typeKeys
} from './support/app'
import { STUB_ROOT } from './support/env'

/** The channel and first argument of a call to the bridge. */
function calledWith(body: string | null): { channel: string; target: string } {
  try {
    const { channel, args } = JSON.parse(body ?? '')
    return { channel: String(channel), target: String(args?.[0]) }
  } catch {
    // A multipart upload.
    return { channel: '', target: '' }
  }
}

/**
 * Opens two documents and types in the second, then holds its background save
 * where it looks at the document's folder. Returns what lets the save go on,
 * and waits for the upload that follows it.
 */
async function holdSecondDocumentSave(page: Page): Promise<() => Promise<void>> {
  await newTextDocument(page)
  const others = readdirSync(path.join(STUB_ROOT, 'home'))

  let folder = ''
  let release = (): void => {}
  const released = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/ipc/invoke', async (route) => {
    const { channel, target } = calledWith(route.request().postData())
    const [root, id, , ...rest] = target.split('/')
    const isNewFolder = root === 'home' && !others.includes(id) && rest.length === 0
    if (channel === 'fs:lstatSync' && isNewFolder) {
      folder = target
      await released
    }
    await route.continue()
  })

  await page.getByRole('button', { name: 'Home' }).first().click()
  await createFromDashboard(page, 'Document')
  await expect(documentTabs(page)).toHaveCount(2)
  const editor = page
    .locator('.tiptap.ProseMirror[contenteditable="true"]')
    .filter({ visible: true })
    .first()
  await editor.click()
  await typeKeys(page, 'second document')
  await expect
    .poll(() => folder, { message: 'the save of the second document is under way' })
    .not.toBe('')

  return async () => {
    const upload = page.waitForRequest((request) => {
      const { channel, target } = calledWith(request.postData())
      return channel === 'fs:readdir' && target === folder
    })
    release()
    await upload
  }
}

test('the tab switched to during a background save stays in front', async ({ page }) => {
  const finishSave = await holdSecondDocumentSave(page)
  await switchToTab(page, 0)
  await finishSave()
  await expect(documentTabs(page).nth(0)).toHaveClass(/tab-active/)
  await expect(documentTabs(page).nth(1)).not.toHaveClass(/tab-active/)
})

test('a tab closed during its background save stays closed', async ({ page }) => {
  const finishSave = await holdSecondDocumentSave(page)
  await documentTabs(page).nth(1).locator('.ph-x').click()
  await expect(documentTabs(page)).toHaveCount(1)
  await finishSave()
  await expect(documentTabs(page)).toHaveCount(1)
})
