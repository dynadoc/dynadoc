// The conversion of OpenDocument files by the server, seen from the desktop app.
import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'

const { outputFiles } = await build({
  entryPoints: ['src/main/conversion/officeServer.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node'
})
const { convertOffice } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
)

const bytes = new TextEncoder().encode('report')
const server = (answer, token = 'token') => ({
  baseUrl: 'https://server.test',
  getToken: async () => token,
  fetch: typeof answer === 'function' ? answer : async () => answer
})
const json = (body, status = 200) => new Response(JSON.stringify(body), { status })

test('the file is sent with the sign-in, without its name, and comes back converted', async () => {
  let sent
  const answer = await convertOffice(
    'docx-to-odt',
    bytes,
    server(async (url, options) => {
      sent = { url: String(url), options }
      const data = Buffer.from('converted').toString('base64')
      return json({ ok: true, data: 'a.odt', files: [{ path: 'a.odt', data }] })
    })
  )
  assert.equal(new TextDecoder().decode(answer.bytes), 'converted')
  assert.equal(sent.url, 'https://server.test/api/document/convert')
  assert.equal(sent.options.headers.Authorization, 'Bearer token')
  assert.equal(sent.options.body.get('file').name, 'document.docx')
  assert.equal(sent.options.body.get('kind'), 'docx-to-odt')
})

test('each refusal says why', async () => {
  const reason = async (...args) => (await convertOffice('odp-to-pptx', bytes, ...args)).reason
  assert.equal(await reason(server(json({}), '')), 'sign-in')
  assert.equal(await reason(server(json({ error: 'invalid access token' }, 401))), 'sign-in')
  assert.equal(
    await reason(server(json({ error: 'unsupported conversion kind: odp-to-pptx' }, 400))),
    'outdated'
  )
  assert.equal(await reason(server(json({ error: 'damaged' }, 400))), 'failed')
  assert.equal(await reason(server(new Response('<html>', { status: 502 }))), 'failed')
  assert.equal(
    await reason(
      server(async () => {
        throw new TypeError('fetch failed')
      })
    ),
    'offline'
  )
})

test('only the known conversions are asked for', async () => {
  const never = server(() => assert.fail('asked the server'))
  assert.equal((await convertOffice('docx-to-exe', bytes, never)).ok, false)
  assert.equal((await convertOffice('docx-to-odt', '/etc/passwd', never)).ok, false)
})
