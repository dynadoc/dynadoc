/**
 * The guard itself (support/fixtures.ts), on real answers of the stub: it lets
 * refusals by design through whether or not their text can still be read, and
 * still reports any other failed call (#167).
 *
 * The page lives in a context of its own, so the guard under test is the only
 * one that sees these calls.
 */
import { EventEmitter } from 'node:events'
import type { Page, Response } from '@playwright/test'
import { test, expect, Guard } from './support/fixtures'
import { BASE_URL } from './support/env'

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

/**
 * Makes a call from the page and returns the answer.
 *
 * `keepText`: the test reads the text of the answer. The browser drops a
 * refused EventSource at once, often before its text can be read, so a watch
 * call is then made with fetch, which reads it to the end.
 */
async function call(route: string, payload?: unknown, keepText = false): Promise<Response> {
  const [method, path] = route.split(' ')
  const answer = page.waitForResponse((response) => new URL(response.url()).pathname === path)
  await page.evaluate(
    ([method, path, body, keepText]) => {
      const isWatch = path === '/api/ipc/watch'
      const url = isWatch ? `${path}?channel=watch-file&path=home/a.html` : path
      if (isWatch && !keepText) {
        // The way the app opens it.
        const stream = new EventSource(url)
        stream.onerror = () => stream.close()
        return
      }
      fetch(url, { method, body, headers: { 'Content-Type': 'application/json' } })
        .then((answer) => answer.text())
        // The page can close before the answer is read.
        .catch(() => {})
    },
    [method, path, payload ? JSON.stringify(payload) : undefined, keepText] as const
  )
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

/** The ways the browser can treat the text of an answer. */
const TEXT = {
  'its text can be read': async (response: Response) => {
    await response.text()
    return response
  },
  'the page closed before its text was read': async (response: Response) => {
    await page.close()
    await expect(response.text()).rejects.toThrow()
    return response
  },
  // What a reload does to an answer that arrives while it is under way.
  'its text never comes': async (response: Response) =>
    Object.create(response, { text: { value: () => new Promise(() => {}) } }) as Response
}

for (const [when, prepare] of Object.entries(TEXT)) {
  for (const { route, payload } of [
    { route: 'GET /api/ipc/watch' },
    { route: 'GET /api/provisioning/status' },
    { route: 'POST /api/collab/token', payload: {} },
    { route: 'POST /api/ipc/invoke', payload: { channel: 'auth:list-sessions', args: [] } }
  ]) {
    test(`the refusal of ${route} passes when ${when}`, async () => {
      const keepText = when === 'its text can be read'
      const response = await prepare(await call(route, payload, keepText))
      expect(response.status()).toBeGreaterThanOrEqual(400)
      expect(await issuesFor(response)).toEqual([])
    })
  }

  test(`another failed call is reported when ${when}`, async () => {
    const payload = { channel: 'fs:readFile', args: ['home/missing.html'] }
    const response = await prepare(await call('POST /api/ipc/invoke', payload))
    expect(await issuesFor(response)).toEqual([
      expect.stringMatching(/POST \/api\/ipc\/invoke 400 fs:readFile home\/missing\.html/)
    ])
  })
}

for (const { name, answer } of [
  { name: 'another status', answer: { status: 500, body: '' } },
  { name: 'another reason', answer: { status: 404, body: '{"error":"ENOENT: no such file"}' } },
  { name: 'an empty answer', answer: { status: 404, body: '' } },
  { name: 'an answer that is not JSON', answer: { status: 404, body: 'Not Found' } }
]) {
  test(`a watch call that fails with ${name} is reported`, async () => {
    await page.route(/\/api\/ipc\/watch/, (route) => route.fulfill(answer))
    const response = await call('GET /api/ipc/watch', undefined, true)
    expect(await response.text()).toBe(answer.body)
    expect(await issuesFor(response)).toEqual([
      expect.stringContaining(`GET /api/ipc/watch ${answer.status}`)
    ])
  })
}

test("a failure that is not the stub's is reported when its text never comes", async () => {
  await page.route(/\/api\/ipc\/watch/, (route) => route.fulfill({ status: 502, body: 'Bad' }))
  const response = await TEXT['its text never comes'](await call('GET /api/ipc/watch'))
  expect(await issuesFor(response)).toEqual([expect.stringContaining('GET /api/ipc/watch 502')])
})
