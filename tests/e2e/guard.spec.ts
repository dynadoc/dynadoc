/**
 * The guard itself (support/fixtures.ts), on real answers of the stub: it lets
 * refusals by design through whether or not their text can still be read, and
 * still reports any other failed call (#167).
 *
 * The page lives in a context of its own, so the guard under test is the only
 * one that sees these calls.
 */
import { EventEmitter } from 'node:events'
import type { Page, Response, Route } from '@playwright/test'
import { test, expect, Guard, REFUSED_ROUTES } from './support/fixtures'
import { BASE_URL } from './support/env'

const WATCH = '/api/ipc/watch?channel=fs:watch&path=home/a.html'

let page: Page

test.beforeEach(async ({ browser }) => {
  page = await (await browser.newContext()).newPage()
  // An empty page on the app's origin: only the calls made below reach the stub.
  await page.route('**/blank', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
  )
  await page.goto(`${BASE_URL}/blank`)
})

test.afterEach(async () => {
  await page.context().close()
})

/** Opens the watch stream the way the app does and returns the answer. */
async function openWatch(): Promise<Response> {
  const answer = page.waitForResponse((response) => response.url().includes('/api/ipc/watch'))
  await page.evaluate((url) => {
    const stream = new EventSource(url)
    stream.onerror = () => stream.close()
  }, WATCH)
  return answer
}

/** Makes a call the stub refuses and returns the answer. */
async function call(route: string): Promise<Response> {
  if (route === 'GET /api/ipc/watch') return openWatch()
  const [method, path] = route.split(' ')
  const answer = page.waitForResponse(`**${path}`)
  await page.evaluate(([method, path]) => fetch(path, { method }), [method, path])
  return answer
}

/** What the guard reports for this answer. */
async function issuesFor(response: Response): Promise<string[]> {
  const guard = new Guard()
  const events = new EventEmitter()
  guard.attach(events as unknown as Page)
  events.emit('response', response)
  await guard.settle()
  return guard.issues
}

for (const { route, status } of REFUSED_ROUTES) {
  test(`the refusal of ${route} passes when its text can be read`, async () => {
    const response = await call(route)
    expect(response.status()).toBe(status)
    expect(await response.text()).toContain(`${route} is not implemented`)
    expect(await issuesFor(response)).toEqual([])
  })

  test(`the refusal of ${route} passes when the page closed before its text was read`, async () => {
    const response = await call(route)
    await page.close()
    await expect(response.text()).rejects.toThrow()
    expect(response.status()).toBe(status)
    expect(await issuesFor(response)).toEqual([])
  })
}

for (const closed of [false, true]) {
  test(`another failed call is reported, page ${closed ? 'closed' : 'open'}`, async () => {
    const answer = page.waitForResponse('**/api/ipc/invoke')
    await page.evaluate(() =>
      fetch('/api/ipc/invoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel: 'fs:readFile', args: ['home/missing.html'] })
      })
    )
    const response = await answer
    if (closed) {
      await page.close()
      await expect(response.text()).rejects.toThrow()
    }
    expect(await issuesFor(response)).toEqual([
      expect.stringMatching(/POST \/api\/ipc\/invoke \d+ fs:readFile home\/missing\.html/)
    ])
  })
}

for (const { name, answer } of [
  { name: 'another status', answer: { status: 500, body: '' } },
  { name: 'another reason', answer: { status: 404, json: { error: 'ENOENT: no such file' } } },
  { name: 'an empty answer', answer: { status: 404, body: '' } },
  { name: 'an answer that is not JSON', answer: { status: 404, body: 'Not Found' } }
]) {
  test(`a watch call that fails with ${name} is reported`, async () => {
    await page.route(/\/api\/ipc\/watch/, (route: Route) => route.fulfill(answer))
    const response = await openWatch()
    // Read, not lost: the guard has the answer and judges it.
    expect(await response.text()).toBe('json' in answer ? JSON.stringify(answer.json) : answer.body)
    expect(await issuesFor(response)).toEqual([
      expect.stringContaining(`GET /api/ipc/watch ${answer.status}`)
    ])
  })
}
