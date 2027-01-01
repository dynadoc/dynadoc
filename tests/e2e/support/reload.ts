/** Opening a saved document again, as another device would. */
import type { Page } from '@playwright/test'
import { expect, type Guard } from './fixtures'

/**
 * Waits until the app has stopped calling the stub. The guard reads the body of
 * each refused call to know whether it is expected, and a reload discards it.
 */
export async function stubCallsSettled(guard: Guard): Promise<void> {
  let seen = -1
  await expect
    .poll(
      () => {
        const quiet = guard.stubCalls.length === seen
        seen = guard.stubCalls.length
        return quiet
      },
      { message: 'the app stops calling the stub', intervals: [1500], timeout: 30_000 }
    )
    .toBe(true)
  await guard.settle()
}

/** Reloads as a browser that never opened the document would. */
export async function reloadWithoutLocalCopy(page: Page): Promise<void> {
  const names = await page.evaluate(async () =>
    (await indexedDB.databases()).map((database) => database.name ?? '')
  )
  expect(names.length, 'the editor keeps a local copy to drop').toBeGreaterThan(0)
  // Before any script of the app: these requests go ahead of its own.
  await page.addInitScript((list) => list.forEach((name) => indexedDB.deleteDatabase(name)), names)
  await page.reload()
}
