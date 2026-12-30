#!/usr/bin/env node
// The document format 2: what is saved comes back, and nothing else changes.
//
// What this pins down (the rules are in docs/FILE_FORMAT.md)
//   - a document comes back byte for byte, with its folders, also empty ones
//   - links to its own files follow it to another folder
//   - saving again copies the parts that did not change
//   - items keep their ID when they are edited or renamed
//   - parts and fields of a newer or another application are not lost
//   - a file that is too new or damaged says so, and is never overwritten
//   - documents of the first format open, and stay in it unless asked
//   - ordinary ZIP tools can read the file, and edit it
//
// Usage
//   npm run test:smoke:document-format

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const require = createRequire(import.meta.url)

let failures = 0
function check(name, actual, expected = true) {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)]
  if (a === b) return console.log(`[document-format]   ok    ${name}`)
  failures += 1
  console.error(`[document-format]   FAIL  ${name}\n          expected ${b}, got ${a}`)
}

const work = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'ddoc-document-format-')))
const at = (...parts) => path.join(work, ...parts)
const write = (file, content) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}
const read = (file) => fs.readFileSync(file, 'utf8')
const messageOf = (promise) =>
  promise.then(
    () => '',
    (error) => error.message
  )
const listFiles = (folder) =>
  fs
    .readdirSync(folder, { recursive: true })
    .map((name) => name.split(path.sep).join('/'))
    .filter((name) => !name.startsWith('.dynadoc'))
    .sort()
/** Dates in the past, so that the next save may trust them. */
const settle = (folder) => {
  const date = new Date(Date.now() - 60_000)
  for (const name of fs.readdirSync(folder, { recursive: true })) {
    fs.utimesSync(path.join(folder, name), date, date)
  }
}

try {
  const entry = at('entry.ts')
  const source = (file) => JSON.stringify(path.join(repoRoot, 'src/main', file))
  write(
    entry,
    `export { default as Utils } from ${source('utils/Utils')}
     export { openDocument, partStream } from ${source('documentFormat/read')}
     export { splitText } from ${source('documentFormat/splitText')}
     export { toPortableLinks, fromPortableLinks } from ${source('documentFormat/links')}
     export { ZipWriter, ZipReader } from ${source('documentFormat/zip')}`
  )
  const esbuild = path.join(repoRoot, 'node_modules', '.bin', 'esbuild')
  const compiled = at('format.cjs')
  const options = ['--bundle', '--platform=node', '--format=cjs', `--outfile=${compiled}`]
  const built = spawnSync(esbuild, [entry, ...options], { encoding: 'utf8', cwd: repoRoot })
  if (built.status !== 0) throw new Error(`could not compile\n${built.stdout}${built.stderr}`)
  const { Utils, openDocument, partStream, splitText, ...lib } = require(compiled)

  const pack = (folder, file, options = { useNewFormat: true }) =>
    Utils.ddocify(null, folder, file, false, options)
  const unpack = (file, folder, options) => Utils.unddocify(null, file, folder, false, options)
  const inspect = async (file) => {
    const document = await openDocument(file)
    await document?.zip.close()
    return document
  }
  const idsOf = async (file) => Object.fromEntries((await inspect(file)).idByPath)
  const partText = async (file, name) => {
    const document = await openDocument(file)
    const chunks = []
    for await (const chunk of await partStream(document.zip, name)) chunks.push(chunk)
    await document.zip.close()
    return Buffer.concat(chunks).toString('utf8')
  }
  /** Writes a copy of an archive with some parts replaced, added or removed. */
  const alter = async (file, target, changes) => {
    const from = await lib.ZipReader.open(file, 1000)
    const to = await lib.ZipWriter.create(target)
    for (const name of from.entries.keys()) {
      if (!(name in changes)) await to.addFrom(from, name)
    }
    for (const [name, content] of Object.entries(changes)) {
      if (content !== null) await to.addBuffer(name, Buffer.from(content), true)
    }
    await to.finish()
    await to.close()
    await from.close()
    return target
  }

  // --- A document with everything ----------------------------------------
  const uuid = '11111111-1111-4111-8111-111111111111'
  const doc = at('Tom & Jérôme', 'Report')
  const photo = randomBytes(40_000)
  const html = [
    `<p>Text &amp; more — 日本語 😀</p>`,
    `<img src="${doc.replaceAll('&', '&amp;')}/assets/photo.png">`,
    `<img src="ddoc://asset/${encodeURIComponent(`${doc}/assets/photo.png`)}">`,
    `<a href="file://${encodeURI(doc)}/projects/a.html">a</a>`,
    `<shield data-id="s1">U2FsdGVkX1+abc/def==</shield>`,
    `<script>const mark = 'ddoc-root:/x'</script>`
  ].join('\n')
  write(path.join(doc, 'index.html'), html)
  write(path.join(doc, 'index.info.json'), JSON.stringify({ uuid, home: `${doc}/index.html` }))
  write(path.join(doc, `.${uuid}`), uuid)
  write(path.join(doc, '.gitignore'), 'x')
  write(path.join(doc, '.git/config'), 'secret')
  write(path.join(doc, 'share.meta.json'), '{"password":"p"}')
  write(path.join(doc, '.dynadoc-shadow/index.html'), 'old')
  write(path.join(doc, 'projects/a.html'), '<p>A</p>')
  write(path.join(doc, 'projects/deep/er/Budget.sheet.json'), '{"cells":{"A1":1}}')
  write(path.join(doc, 'projects/latin1.html'), Buffer.from([0x3c, 0x70, 0x3e, 0xe9, 0xff]))
  write(path.join(doc, 'assets/photo.png'), photo)
  write(path.join(doc, 'assets/same photo.png'), photo)
  // A sheet saved as binary data: its strings have their length in front.
  const binary = `\u0001\u0002${doc}/assets/photo.png ddoc-root:/\u0003`
  write(path.join(doc, 'assets/sheets/binary.json'), binary)
  write(path.join(doc, 'styles/main.css'), 'p{}')
  write(path.join(doc, 'files/data.XYZ-1'), 'raw')
  write(path.join(doc, 'empty.txt'), '')
  fs.mkdirSync(path.join(doc, 'projects/empty folder'))
  settle(doc)

  const file = at('Report.xddoc')
  await pack(doc, file)
  const document = await inspect(file)
  check(
    'the file says what it is',
    document.manifest.format + document.manifest.version,
    'dynadoc2.0'
  )
  check('it carries the ID of the document', document.manifest.id, uuid)
  const head = fs.readFileSync(file).subarray(30, 80).toString('latin1')
  check(
    'the type can be read from the first bytes',
    head.startsWith('mimetypeapplication/vnd.dynadoc')
  )
  check(
    'the same image is stored once',
    [...document.zip.entries.keys()].filter((n) => n.startsWith('media/')).length,
    1
  )
  const stored = await partText(
    file,
    document.items.get(document.idByPath.get('index.html')).parts[0]
  )
  check('the path of the computer is not in the text', stored.includes(work), false)
  const info = await partText(
    file,
    document.items.get(document.idByPath.get('index.info.json')).parts[0]
  )
  check('nor in its settings', info.includes(work), false)
  check(
    'no file of the package is left behind',
    fs.readdirSync(work).filter((n) => /partial|unpack/.test(n)),
    []
  )

  const same = at('same place')
  await unpack(file, same)
  const expected = listFiles(doc).filter(
    (name) => !/^\.git(\/|$)|^\.1111|shadow|share\.meta/.test(name)
  )
  check('every file and folder comes back', listFiles(same), expected)
  fs.rmSync(path.join(same, 'index.html'))
  await unpack(file, doc)
  const back = expected.filter((name) => fs.statSync(path.join(doc, name)).isFile())
  check(
    'texts come back byte for byte in the same folder',
    read(path.join(doc, 'index.html')),
    html
  )
  check(
    'a text that is not UTF-8 too',
    fs.readFileSync(path.join(doc, 'projects/latin1.html')).toString('hex'),
    '3c703ee9ff'
  )
  check('images too', fs.readFileSync(path.join(doc, 'assets/same photo.png')).equals(photo))
  check('all other files are there', back.length, 12)

  const elsewhere = at('other computer', 'Rapport')
  await unpack(file, elsewhere)
  const moved = read(path.join(elsewhere, 'index.html'))
  check('links follow the document', moved.includes(`src="${elsewhere}/assets/photo.png"`))
  check('encoded links too', moved.includes(encodeURIComponent(`${elsewhere}/assets/photo.png`)))
  check('and file: links', moved.includes(`file://${encodeURI(elsewhere)}/projects/a.html`))
  check(
    'no link to the old folder is left',
    moved.includes('Jérôme') || moved.includes('J%C3%A9r'),
    false
  )
  check('a text that looks like a mark is kept', moved.includes(`'ddoc-root:/x'`))
  check('protected passages are kept', moved.includes('U2FsdGVkX1+abc/def=='))
  check(
    'binary data is not touched',
    read(path.join(elsewhere, 'assets/sheets/binary.json')),
    binary
  )
  check(
    'settings follow too',
    JSON.parse(read(path.join(elsewhere, 'index.info.json'))).home,
    `${elsewhere}/index.html`
  )

  // --- Saving again ------------------------------------------------------
  const before = await idsOf(file)
  settle(doc)
  await pack(doc, file)
  write(path.join(doc, 'projects/a.html'), '<p>A changed</p>')
  fs.renameSync(
    path.join(doc, 'projects/deep/er/Budget.sheet.json'),
    path.join(doc, 'projects/Costs.sheet.json')
  )
  fs.rmSync(path.join(doc, 'styles'), { recursive: true })
  await pack(doc, file, {})
  const after = await idsOf(file)
  check('a document in format 2 stays in it', Boolean(await inspect(file)))
  check('an edited item keeps its ID', after['projects/a.html'], before['projects/a.html'])
  check(
    'a renamed item too',
    after['projects/Costs.sheet.json'],
    before['projects/deep/er/Budget.sheet.json']
  )
  check('an untouched item too', after['index.html'], before['index.html'])
  check('a deleted one is gone', 'styles/main.css' in after, false)
  const again = at('again')
  await unpack(file, again)
  check('the edit is saved', read(path.join(again, 'projects/a.html')), '<p>A changed</p>')

  // Changed without a new date or size, right after a save.
  write(path.join(doc, 'projects/a.html'), '<p>A one one</p>')
  await pack(doc, file)
  const dated = fs.statSync(path.join(doc, 'projects/a.html'))
  write(path.join(doc, 'projects/a.html'), '<p>A two two</p>')
  fs.utimesSync(path.join(doc, 'projects/a.html'), dated.atime, dated.mtime)
  await pack(doc, file)
  await unpack(file, again)
  check(
    'a quick second edit is not missed',
    read(path.join(again, 'projects/a.html')),
    '<p>A two two</p>'
  )

  // --- A long text -------------------------------------------------------
  const paragraph = (n) => `<p>${n} ${randomBytes(300).toString('hex')}</p>\n`
  const blocks = Array.from({ length: 6000 }, (_, n) => paragraph(n))
  const long = blocks.join('')
  check('a short text is one piece', splitText(html), [html])
  check('pieces join into the text', splitText(long).join('') === long)
  write(path.join(doc, 'projects/long.html'), long)
  await pack(doc, file)
  const partsOf = async () => {
    const opened = await inspect(file)
    return opened.items.get(opened.idByPath.get('projects/long.html')).parts
  }
  const pieces = await partsOf()
  blocks.splice(3000, 0, '<p>one more</p>\n')
  write(path.join(doc, 'projects/long.html'), blocks.join(''))
  await pack(doc, file)
  const changed = (await partsOf()).filter((part) => !pieces.includes(part))
  check('a long text is cut in pieces', pieces.length > 5)
  check('an edit changes one or two of them', changed.length > 0 && changed.length <= 2)
  await unpack(file, again)
  check('and the text is right', read(path.join(again, 'projects/long.html')) === blocks.join(''))

  // --- Other applications and newer versions ------------------------------
  const tree = JSON.parse(await partText(file, 'tree.json'))
  tree.colour = 'blue'
  tree.items.find((item) => item.name === 'a.html').rating = 5
  const manifest = JSON.parse(await partText(file, 'manifest.json'))
  const extended = await alter(file, at('Extended.xddoc'), {
    'tree.json': JSON.stringify(tree),
    'manifest.json': JSON.stringify({ ...manifest, version: '2.7', theme: { a: 1 } }),
    'ext/com.example/notes.bin': 'plugin data',
    'history/1.json': '{}',
    'unknown.txt': 'added by an older version'
  })
  const plugin = at('plugin')
  await unpack(extended, plugin)
  check(
    'a newer minor version opens',
    read(path.join(plugin, 'projects/a.html')),
    '<p>A two two</p>'
  )
  check(
    'unknown parts are not shown as files',
    listFiles(plugin).some((n) => /ext|history|unknown/.test(n)),
    false
  )
  write(path.join(plugin, 'projects/a.html'), 'new')
  await pack(plugin, extended)
  const kept = await inspect(extended)
  check(
    'parts of other applications are kept',
    await partText(extended, 'ext/com.example/notes.bin'),
    'plugin data'
  )
  check('and history', kept.zip.entries.has('history/1.json'))
  check(
    'and unknown fields',
    [
      kept.manifest.theme,
      kept.tree.colour,
      kept.items.get(kept.idByPath.get('projects/a.html')).rating
    ],
    [{ a: 1 }, 'blue', 5]
  )

  const refused = async (name, changes) => {
    const target = await alter(file, at(`${name}.xddoc`), changes)
    const folder = at(`refused ${name}`)
    write(path.join(folder, 'index.html'), 'my edits')
    const message = await messageOf(unpack(target, folder))
    check(`${name}: the working copy is untouched`, listFiles(folder), ['index.html'])
    return { message, target }
  }
  const major = await refused('major', {
    'manifest.json': JSON.stringify({ ...manifest, version: '3.0' })
  })
  check('a newer major version is refused clearly', major.message.startsWith('DOCUMENT_TOO_NEW'))
  const feature = await refused('feature', {
    'manifest.json': JSON.stringify({ ...manifest, requires: ['tree/1', 'magic/1'] })
  })
  check('an unknown requirement too', feature.message.includes('magic/1'))
  const bytes = fs.readFileSync(major.target)
  check(
    'saving over it is refused',
    (await messageOf(pack(doc, major.target))).startsWith('DOCUMENT_TOO_NEW')
  )
  check('and leaves it as it was', fs.readFileSync(major.target).equals(bytes))
  const missing = await refused('missing', { [pieces[0]]: null, 'tree.json': null })
  check('a missing list is a damaged file', missing.message.startsWith('DOCUMENT_DAMAGED'))
  const withItem = (item) => ({
    'tree.json': JSON.stringify({
      items: [...tree.items, { id: 'x', kind: 'file', parts: [], ...item }]
    })
  })
  for (const name of ['../out', '..', 'a\\b', '.dynadoc', '.DynaDoc', '']) {
    const { message } = await refused('name', withItem({ name }))
    check(`the name ${JSON.stringify(name)} is refused`, message.startsWith('DOCUMENT_DAMAGED'))
  }
  const loop = await refused('loop', withItem({ name: 'n', kind: 'folder', parent: 'x' }))
  check('a folder inside itself is refused', loop.message.startsWith('DOCUMENT_DAMAGED'))
  const twice = await refused('twice', withItem({ name: 'index.html' }))
  check('two files with the same path are refused', twice.message.startsWith('DOCUMENT_DAMAGED'))

  // One byte changed inside the photo.
  const damaged = at('Damaged.xddoc')
  const content = fs.readFileSync(file)
  content[content.indexOf(photo.subarray(100, 140))] ^= 0xff
  fs.writeFileSync(damaged, content)
  const report = await messageOf(unpack(damaged, at('damaged')))
  check('a damaged part is found and named', /^DOCUMENT_DAMAGED.*media\//.test(report))
  fs.writeFileSync(damaged, fs.readFileSync(file).subarray(0, 60_000))
  check('a cut file is refused', (await messageOf(unpack(damaged, at('damaged')))) !== '')

  const limits = { maxTotalBytes: 1e9, maxEntries: 1e4, ratioFloorBytes: 1e6, maxRatio: 10 }
  const bomb = await alter(file, at('Bomb.xddoc'), { 'ext/zeros.bin': Buffer.alloc(9e7) })
  check(
    'a part that is far too large is refused',
    (await messageOf(unpack(bomb, at('bomb'), { limits }))).includes('too large')
  )

  // --- The first format --------------------------------------------------
  const old = at('old')
  write(path.join(old, 'index.html'), '<p>old</p>')
  write(path.join(old, 'manifest.json'), '{"name":"a file of the user"}')
  write(path.join(old, 'tree.json'), '[]')
  write(path.join(old, `.${uuid}`), uuid)
  const oldFile = at('Old.xddoc')
  await pack(old, oldFile, {})
  check('the first format stays the default', await inspect(oldFile), null)
  await pack(old, oldFile, {})
  check('and is kept when saving again', await inspect(oldFile), null)
  const oldCopy = at('old copy')
  await unpack(oldFile, oldCopy)
  check('it opens', read(path.join(oldCopy, 'manifest.json')), '{"name":"a file of the user"}')
  const original = fs.readFileSync(oldFile)
  await pack(old, oldFile)
  const backup = at('Old.v1-backup.xddoc')
  check('converting keeps the original', fs.readFileSync(backup).equals(original))
  write(path.join(old, 'index.html'), '<p>newer</p>')
  await pack(old, oldFile)
  check('once', fs.readFileSync(backup).equals(original))
  await unpack(oldFile, oldCopy)
  check('files named like ours are kept', read(path.join(oldCopy, 'tree.json')), '[]')
  await unpack(backup, oldCopy)
  check('the original opens again', read(path.join(oldCopy, 'index.html')), '<p>old</p>')
  check(
    'and nothing of format 2 is remembered',
    fs.existsSync(path.join(oldCopy, '.dynadoc')),
    false
  )
  const plain = at('plain folder')
  write(path.join(plain, 'a.txt'), 'a')
  await pack(plain, at('Plain.xddoc'))
  check('a folder of the user gets no extra file', fs.readdirSync(plain), ['a.txt'])

  // --- Ordinary tools ----------------------------------------------------
  const has = (tool) => !spawnSync(tool, ['-v'], { encoding: 'utf8' }).error
  if (has('unzip')) {
    check('unzip accepts the file', spawnSync('unzip', ['-tq', file]).status, 0)
    const byHand = at('by hand')
    spawnSync('unzip', ['-q', file, '-d', byHand])
    const part = JSON.parse(read(path.join(byHand, 'tree.json'))).items.find(
      (item) => item.name === 'a.html'
    ).parts[0]
    write(path.join(byHand, part), '<p>edited by hand</p>')
    if (has('zip')) {
      const rezipped = at('By hand.xddoc')
      spawnSync('zip', ['-qr', rezipped, '.'], { cwd: byHand })
      const copy = at('by hand copy')
      await unpack(rezipped, copy)
      check(
        'a part edited by hand is accepted',
        read(path.join(copy, 'projects/a.html')),
        '<p>edited by hand</p>'
      )
      write(path.join(copy, 'projects/new.html'), 'n')
      await pack(copy, rezipped)
      await unpack(rezipped, copy)
      check(
        'and kept by the next save',
        read(path.join(copy, 'projects/a.html')),
        '<p>edited by hand</p>'
      )
    }
  }

  // --- A file written by the server ---------------------------------------
  const server = at('server')
  await unpack(path.join(repoRoot, 'tests/fixtures/document-format/server.xddoc'), server)
  check(
    'a file of the server opens',
    read(path.join(server, 'index.html')).includes(`src="${server}/assets/a.png"`)
  )
  check('with its folders', fs.existsSync(path.join(server, 'projects/empty')))

  // --- Windows paths, checked on any system -------------------------------
  const root = 'C:\\Users\\Zoë\\Report'
  const windows = `<img src="C:\\Users\\Zoë\\Report\\assets\\a b.png"><img src="ddoc://asset/${encodeURIComponent(`${root}\\assets\\a.png`)}">`
  const portable = lib.toPortableLinks(windows, root, 'html')
  check(
    'Windows links become portable',
    portable,
    '<img src="ddoc-root:/assets/a b.png"><img src="ddoc://asset/ddoc-root:%2Fassets%2Fa.png">'
  )
  check(
    'and open on another system',
    lib.fromPortableLinks(portable, '/home/zoe', 'html'),
    '<img src="/home/zoe/assets/a b.png"><img src="ddoc://asset/%2Fhome%2Fzoe%2Fassets%2Fa.png">'
  )
} catch (error) {
  failures += 1
  console.error('[document-format] FAIL', error)
} finally {
  fs.rmSync(work, { recursive: true, force: true })
}

if (failures > 0) {
  console.error(`[document-format] ${failures} check(s) failed`)
  process.exit(1)
}
console.log('[document-format] all checks passed')
