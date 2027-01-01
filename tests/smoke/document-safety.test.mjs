#!/usr/bin/env node
// Opening, saving and restoring a document must not lose or leak anything.
//
// Why this exists
//   Each block below failed before it was written:
//     - opening a document over its old working copy brought deleted files back
//       and overwrote unsaved edits
//     - a small archive could unpack to any size
//     - .git and share.meta.json were packed with the document
//     - an automatic version held only the files changed since the previous
//       one, and restoring it replaced the whole document with those
//     - a configuration without a page layout lost its security settings
//     - an expired document deleted the reader's own file
//     - one syntax error in vars.json erased every variable
//     - two files of the same name shared one folder, sealed or not
//
// Usage
//   npm run test:smoke:document-safety

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { build } from 'esbuild'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const require = createRequire(import.meta.url)
const RENDERER = path.join(repoRoot, 'src/renderer/src')

let failures = 0
function check(name, actual, expected = true) {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)]
  if (a === b) return console.log(`[document-safety]   ok    ${name}`)
  failures += 1
  console.error(`[document-safety]   FAIL  ${name}\n          expected ${b}, got ${a}`)
}

const work = fs.mkdtempSync(path.join(tmpdir(), 'ddoc-document-safety-'))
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

/** Bundles one source file, replacing the imports named in `stubs`. */
async function load(name, contents, stubs = {}) {
  const outfile = at(`${name}.cjs`)
  await build({
    stdin: { contents, resolveDir: repoRoot, loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile,
    logLevel: 'error',
    plugins: [
      {
        name: 'stubs',
        setup(b) {
          b.onResolve({ filter: /.*/ }, (args) => {
            const key = Object.keys(stubs).find((end) => args.path.endsWith(end))
            return key ? { path: key, namespace: 'stub' } : undefined
          })
          b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({
            contents: stubs[args.path],
            resolveDir: repoRoot
          }))
        }
      }
    ]
  })
  return require(outfile)
}

try {
  const { Utils, backupUnsavedCache } = await load(
    'main',
    `export { default as Utils } from './src/main/utils/Utils'
     export { backupUnsavedCache } from './src/main/utils/unsavedCacheBackup'`
  )
  const listing = async (archive) => {
    const out = at('listing')
    fs.rmSync(out, { recursive: true, force: true })
    await Utils.unddocify(null, archive, out)
    return fs
      .readdirSync(out, { recursive: true })
      .filter((f) => fs.statSync(path.join(out, f)).isFile())
      .map((f) => f.split(path.sep).join('/'))
      .sort()
  }

  // --- What goes into the file -------------------------------------------
  const source = at('source')
  write(path.join(source, 'index.html'), '<p>one</p>')
  write(path.join(source, 'projects/a.html'), 'A')
  write(path.join(source, 'projects/old.html'), 'old')
  write(path.join(source, 'assets/img/photo.png'), Buffer.alloc(4096, 7))
  write(path.join(source, '.git/config'), 'url = https://user:token@host')
  write(path.join(source, 'share.meta.json'), '{"password":"p"}')
  write(path.join(source, 'assets/.DS_Store'), 'x')
  const first = at('Report.xddoc')
  await Utils.ddocify(null, source, first)
  check('private files are not packed', await listing(first), [
    'assets/img/photo.png',
    'index.html',
    'projects/a.html',
    'projects/old.html'
  ])

  // --- Opening over an older working copy --------------------------------
  const uuid = '11111111-1111-4111-8111-111111111111'
  const cacheRoot = at('cache')
  const cache = path.join(cacheRoot, 'docs/Report')
  await Utils.unddocify(null, first, cache)
  write(path.join(cache, `.${uuid}`), uuid)
  write(path.join(cache, 'share.meta.json'), '{"docUuid":"d"}')
  write(path.join(cache, 'May/.22222222-2222-4222-8222-222222222222'), '')
  write(path.join(cache, 'May/index.html'), 'another document')
  fs.rmSync(path.join(source, 'projects/old.html'))
  const second = at('Report-2.xddoc')
  await Utils.ddocify(null, source, second)

  write(path.join(cache, 'index.html'), '<p>UNSAVED</p>')
  const open = () =>
    Utils.unddocify(null, second, cache, false, {
      onBeforeReplace: (folder) => backupUnsavedCache(folder, cacheRoot)
    })
  await open()
  check('a deleted file stays deleted', fs.existsSync(path.join(cache, 'projects/old.html')), false)
  check('the saved text is shown', read(path.join(cache, 'index.html')), '<p>one</p>')
  check('the identity marker is kept', fs.existsSync(path.join(cache, `.${uuid}`)))
  check('the share information is kept', fs.existsSync(path.join(cache, 'share.meta.json')))
  check(
    'a document in a subfolder is kept',
    read(path.join(cache, 'May/index.html')),
    'another document'
  )

  const indexPath = path.join(cacheRoot, 'snapshots', uuid, 'index.json')
  const kept = JSON.parse(read(indexPath))
  check('unsaved edits become one version', [kept.length, kept[0].complete], [1, true])
  await listing(kept[0].path)
  check('and that version holds them', read(at('listing/index.html')), '<p>UNSAVED</p>')
  await open()
  check('opening again adds no version', JSON.parse(read(indexPath)).length, 1)

  // --- Files that must be refused ----------------------------------------
  const damaged = at('damaged.xddoc')
  fs.writeFileSync(damaged, fs.readFileSync(second).subarray(0, -60))
  check('a cut file is refused', (await messageOf(Utils.unddocify(null, damaged, cache))) !== '')
  check('and the working copy survives', read(path.join(cache, 'index.html')), '<p>one</p>')

  const bomb = at('bomb')
  write(path.join(bomb, 'index.html'), Buffer.alloc(8 * 1024 * 1024))
  await Utils.ddocify(null, bomb, at('bomb.xddoc'))
  const limits = { maxEntries: 10, maxTotalBytes: 1e9, maxRatio: 200, ratioFloorBytes: 1024 * 1024 }
  check(
    'an archive that grows out of proportion is refused',
    /too large/.test(
      await messageOf(Utils.unddocify(null, at('bomb.xddoc'), at('b'), false, { limits }))
    )
  )
  check(
    'nothing is left behind',
    fs.readdirSync(work).filter((n) => n.endsWith('.unpack')),
    []
  )

  const { ZipFile } = require('yazl')
  const twice = new ZipFile()
  twice.addBuffer(Buffer.from('1'), 'index.html')
  twice.addBuffer(Buffer.from('2'), 'index.html')
  twice.end()
  await fsp.writeFile(at('twice.xddoc'), twice.outputStream)
  check(
    'the same name twice is refused',
    /twice/.test(await messageOf(Utils.unddocify(null, at('twice.xddoc'), at('t'))))
  )

  // --- Automatic versions --------------------------------------------------
  globalThis.window = {
    api: {
      getCacheDir: async () => cacheRoot,
      ddocify: (from, to) => Utils.ddocify(null, from, to),
      unddocify: (from, to) => Utils.unddocify(null, from, to)
    }
  }
  globalThis.__opened = []
  globalThis.__closed = []
  globalThis.__notices = []
  const nodeApiStub = `
    const fs = require('fs'), fsp = require('fs/promises'), path = require('path')
    exports.nodeApi = { fs, path, fsPromises: { ...fsp, exists: async (p) => fs.existsSync(p) } }`
  const versions = await load(
    'versions',
    `export * from './src/renderer/src/services/save/savePipeline.service'`,
    {
      'utils/EditorHelpers': 'export default {}',
      'utils/Utils': `export default { MAIN_DOCUMENT_FILE: 'index.html',
        DYNADOC_EXTENSIONS: { default: '.xddoc', secured: '.sddoc' },
        DYNADOC_EXTENSIONS_FORMAT: { default: 'xddoc', secured: 'sddoc' },
        flushPendingWrites: async () => {} }`,
      'stores/editor.store': `import { writable } from 'svelte/store'
        export const _$_documentEditorsList = {
          ...writable([]),
          closeTab: (id) => globalThis.__closed.push(id),
          getList: () => globalThis.__tabs ?? [],
          getActiveSync: () => globalThis.__active ?? null,
          setActive() {} }`,
      'stores/common.store': `import { writable } from 'svelte/store'
        export const _$_currentView = writable('home')
        export const _$_lastSaveDirectory = null`,
      'libs/platform': `export default {
        SUPPORTED_PLATFORMS: { desktop: 'desktop' }, getPlatform: () => 'desktop' }`,
      'utils/collabUtils': 'export const buildCollabDocId = async () => "room"',
      'svelte-i18n': `export const _ = { subscribe: (run) => { run((key) => key); return () => {} } }`,
      'svelte-hot-french-toast': 'export default (text) => globalThis.__notices.push(text)',
      'utils/common.utils': `export default {
        addNewDocumentEditor: async (p) => { globalThis.__opened.push(p) } }`,
      'stores/secureLease.store': `export const isSecureLeaseAvailable = () => true
        export const notifySecureLeaseRequired = () => {}`,
      'shims/node': nodeApiStub
    }
  )
  const docUuid = '33333333-3333-4333-8333-333333333333'
  const docCache = path.join(cacheRoot, 'docs/Thesis')
  const docPath = at('Thesis.xddoc')
  write(path.join(docCache, 'index.html'), 'v1')
  write(path.join(docCache, 'projects/a.html'), 'chapter')
  await Utils.ddocify(null, docCache, docPath)
  const editor = {
    uuid: docUuid,
    document: {
      uuid: docUuid,
      name: 'Thesis',
      path: docPath,
      cachePath: docCache,
      cacheDirPath: docCache,
      extension: '.xddoc',
      isSecured: false,
      getDocumentName: () => 'Thesis'
    }
  }
  const v1 = await versions.saveSnapshot(editor, { force: true })
  write(path.join(docCache, 'index.html'), 'version 2')
  const v2 = await versions.saveSnapshot(editor, { force: true })
  check('every version holds the whole document', await listing(v2), [
    'index.html',
    'projects/a.html'
  ])
  check(
    'nothing changed, no new version',
    await versions.saveSnapshot(editor, { force: true }),
    null
  )

  write(path.join(docCache, 'index.html'), 'version 3, not saved')
  // One of its files is on display: the whole document goes back, and the file stays open.
  const childPath = path.join(docCache, 'projects/a.html')
  const child = {
    uuid: 'child',
    document: { ...editor.document, path: childPath, isFilePartOfAParentDocument: () => true }
  }
  globalThis.__tabs = [editor, child]
  globalThis.__active = editor
  check('restoring succeeds', await versions.restoreSnapshot(child, v1))
  check(
    'every tab of the document is closed and opened again',
    [globalThis.__closed, globalThis.__opened],
    [
      [docUuid, 'child'],
      [docPath, childPath]
    ]
  )
  globalThis.__tabs = [editor]
  globalThis.__active = null
  check('the document keeps all its files', await listing(docPath), [
    'index.html',
    'projects/a.html'
  ])
  check('with the text of that version', read(at('listing/index.html')), 'v1')
  const afterRestore = await versions.listSnapshots(editor)
  await listing(afterRestore[0].path)
  check(
    'what was replaced is a version too',
    read(at('listing/index.html')),
    'version 3, not saved'
  )

  // A version written by an earlier release: only the changed file.
  const versionsDir = path.join(cacheRoot, 'snapshots', docUuid)
  write(at('partial/index.html'), 'old partial text')
  const partial = path.join(versionsDir, 'Thesis-old.xddoc')
  await Utils.ddocify(null, at('partial'), partial)
  const known = JSON.parse(read(path.join(versionsDir, 'index.json')))
  known.push({ path: partial, createdAt: '2026-01-01T00:00:00.000Z' })
  write(path.join(versionsDir, 'index.json'), JSON.stringify(known))
  check('an old partial version can be restored', await versions.restoreSnapshot(editor, partial))
  check('without losing the other files', await listing(docPath), ['index.html', 'projects/a.html'])
  check('and with its own text', read(at('listing/index.html')), 'old partial text')
  check(
    'no unprotected copy is left',
    fs.readdirSync(versionsDir).filter((n) => n.startsWith('tmp-')),
    []
  )

  const loose = at('desk/page.html')
  write(loose, '<p>loose</p>')
  write(at('desk/private.txt'), 'unrelated')
  const looseEditor = {
    uuid: 'loose',
    document: {
      uuid: 'loose',
      name: 'page',
      path: loose,
      dirPath: at('desk'),
      cachePath: '',
      getDocumentName: () => 'page'
    }
  }
  check(
    'a loose file never packs the folder it is in',
    await versions.saveSnapshot(looseEditor, { force: true }),
    null
  )
  await versions.restoreSnapshot(looseEditor, v2)
  check('and is never overwritten by an archive', read(loose), '<p>loose</p>')

  // --- The file or the local copy -----------------------------------------
  const memory = new Map()
  globalThis.localStorage = {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value)
  }
  const local = await load('local', `export * from './src/renderer/src/utils/localTextState'`, {
    'shims/node': nodeApiStub
  })
  check('a file never opened is unknown', await local.compareArchive(docPath, docCache), 'unknown')
  await local.rememberArchive(docPath, docCache)
  check('an untouched file is the same', await local.compareArchive(docPath, docCache), 'same')
  check('but not for another folder', await local.compareArchive(docPath, at('x')), 'unknown')

  // "Report.xddoc", "Report.sddoc" and "Report.docx" lead to one folder. The
  // text of the sealed one was then saved, readable, into the plain one.
  const [plain, sealed, usual] = [at('Report.xddoc'), at('Report.sddoc'), at('cache/Report')]
  const apart = at('cache/55555555-5555-4555-8555-555555555555/Report')
  write(sealed, 'sealed')
  const folderOf = (file) => local.workingFolderFor(file, usual, apart)
  check('the first file gets the usual folder', folderOf(plain), usual)
  await local.rememberArchive(plain, usual)
  check(
    'and finds it again',
    [folderOf(plain), await local.compareArchive(plain, usual)],
    [usual, 'same']
  )
  check('a sealed file of the same name gets its own', folderOf(sealed), apart)
  check('so does an Office file', folderOf(at('Report.docx')), apart)
  await local.rememberArchive(sealed, apart)
  check('and keeps it', local.workingFolderFor(sealed, usual, at('other/Report')), apart)
  check('the plain one is still the same', await local.compareArchive(plain, usual), 'same')
  await local.rememberArchive(sealed, usual)
  check('Save As takes the folder', await local.compareArchive(plain, usual), 'unknown')
  check('and the first file moves out of it', folderOf(plain), apart)
  check(
    'upper and lower case are one folder',
    local.workingFolderFor(plain, at('CACHE/report').replace(at('CACHE'), at('cache')), apart),
    apart
  )

  const [shared, fresh] = ['66666666-6666-4666-8666-666666666666', 'fresh-uuid']
  const uuidOf = async (file, next = fresh) => {
    const { uuid, isInherited } = await local.uuidForFile(file, shared, next)
    return [uuid, isInherited]
  }
  write(plain, 'plain')
  check('a uuid is for the first file', await uuidOf(plain), [shared, false])
  check('again', await uuidOf(plain), [shared, false])
  check('a copy gets its own', await uuidOf(sealed), [fresh, false])
  check('the same each time', await uuidOf(sealed, 'another'), [fresh, false])
  local.moveUuidTo(sealed, shared)
  check('Save As takes the uuid', await uuidOf(plain, 'plain-uuid'), ['plain-uuid', false])
  fs.renameSync(sealed, at('Renamed.sddoc'))
  check('a renamed file keeps it', await uuidOf(at('Renamed.sddoc')), [shared, true])

  const store = globalThis.localStorage.setItem
  globalThis.localStorage.setItem = () => {
    throw new Error('full')
  }
  local.claimFolder(sealed, at('cache/Full'))
  check(
    'a full storage mixes nothing',
    local.workingFolderFor(plain, at('cache/Full'), apart),
    apart
  )
  globalThis.localStorage.setItem = store

  globalThis.__opened = []
  globalThis.__closed = []
  check('a tab whose file is the same stays', await versions.reopenIfReplaced(editor), false)
  check('and is not closed', globalThis.__closed, [])
  write(docPath, 'received from someone else')
  check('a replaced file is seen', await local.compareArchive(docPath, docCache), 'changed')
  const twiceAtOnce = [versions.reopenIfReplaced(editor), versions.reopenIfReplaced(editor)]
  check('its tab is loaded again', await Promise.all(twiceAtOnce), [true, true])
  check('once', [globalThis.__closed, globalThis.__opened], [[docUuid], [docPath]])
  check('and the user is told', globalThis.__notices, ['documentReplacedOutside'])

  // --- Security settings, expiry, variables -------------------------------
  const { DocumentConfiguration } = await load(
    'config',
    `export { DocumentConfiguration } from './src/renderer/src/models/DocumentInfo'`
  ).catch(() => ({}))
  if (DocumentConfiguration) {
    const security = { ephemeral: { enabled: true, rules: [{ id: 'r' }] } }
    const config = DocumentConfiguration.fromJSON({ security })
    check('security survives a missing page layout', config.security, security)
    check('and the page layout falls back', typeof config.pagination?.pageWidth, 'number')
    check('an empty configuration still opens', DocumentConfiguration.fromJSON(null).security, null)
  } else {
    check('DocumentInfo.ts could be loaded', false)
  }

  const model = read(path.join(RENDERER, 'models/Document.ts'))
  const policyStart = model.indexOf('private async _applyEphemeralPolicy(')
  const policy = model.slice(policyStart, model.indexOf('getEphemeralTimeRemaining()', policyStart))
  check('the expiry policy was found', policyStart > 0)

  const copyStart = model.indexOf('async function copyVersions(')
  const { copyVersions } = await load(
    'copyVersions',
    `import { nodeApi } from 'shims/node'
     ${model.slice(copyStart, model.indexOf('\n}\n', copyStart) + 3)}
     export { copyVersions }`,
    { 'shims/node': nodeApiStub }
  )
  const history = at('history')
  const old = (name) => path.join(history, 'snapshots/old', name)
  write(old('a.xddoc'), 'A')
  write(old('b.sddoc'), 'B')
  const listed = ['a.xddoc', 'b.sddoc', 'missing.xddoc'].map((n) => ({
    path: old(n),
    createdAt: n
  }))
  write(old('index.json'), JSON.stringify(listed))
  await copyVersions(history, 'old', 'new', '.xddoc')
  const copiedTo = path.join(history, 'snapshots/new/a.xddoc')
  check(
    'a copy keeps the versions of its own kind',
    JSON.parse(read(path.join(history, 'snapshots/new/index.json'))),
    [{ path: copiedTo, createdAt: 'a.xddoc' }]
  )
  check('and the first document its own', [read(copiedTo), read(old('a.xddoc'))], ['A', 'A'])

  check('expiry deletes no path by itself', /\.(rm|unlink|rmdir)\(|deleteFile/.test(policy), false)
  check('expiry still refuses to open', /throw new Error\(`EPHEMERAL_EXPIRED::/.test(policy))

  const page = read(path.join(repoRoot, 'src/renderer/index.html'))
  check('inline event handlers are blocked', /script-src-attr 'none'/.test(page))

  const main = read(path.join(repoRoot, 'src/main/index.ts'))
  const live = main.replace(/\/\*[\s\S]*?\*\//g, '')
  const direct = live.split("webContents.send('app:open-file'").length - 1
  check('files opened from the system go through one granting function', direct, 1)
  check(
    'which records the grant first',
    /grantUserChosenPath\(\{ path: filePath, directory: false \}\)\s+window\.webContents\.send\('app:open-file'/.test(
      main
    )
  )

  const variables = read(
    path.join(RENDERER, 'extensions/tiptap/CustomVarExtension/stores/variableManipulator.ts')
  )
  const from = variables.indexOf('async function readVarsBeforeSave(')
  const helper = variables.slice(from, variables.indexOf('\n}\n', from) + 3)
  const { readVarsBeforeSave } = await load(
    'vars',
    `import { nodeApi } from 'shims/node'\n${helper}\nexport { readVarsBeforeSave }`,
    { 'shims/node': nodeApiStub }
  )
  const varsFile = at('vars/vars.json')
  write(varsFile, '{"client":{"value":"ACME"}')
  const error = console.error
  console.error = () => {}
  const damagedVars = await readVarsBeforeSave(varsFile)
  console.error = error
  check('damaged variables are not merged', damagedVars.existing, {})
  const copies = fs.readdirSync(at('vars')).filter((n) => n.includes('.damaged-'))
  check('a copy of the damaged file is kept', copies.length, 1)
  check('with its content', read(at('vars', copies[0])), '{"client":{"value":"ACME"}')
  write(varsFile, '{"client":{"value":"ACME"}}')
  check('valid variables are read', (await readVarsBeforeSave(varsFile)).existing, {
    client: { value: 'ACME' }
  })
  check('both save paths use it', variables.split('await readVarsBeforeSave(').length - 1, 2)

  if (failures > 0) {
    console.error(`\n[document-safety] FAIL: ${failures} check(s) failed\n`)
    process.exitCode = 1
  } else {
    console.log('[document-safety] OK')
  }
} finally {
  fs.rmSync(work, { recursive: true, force: true })
}
