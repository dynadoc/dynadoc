// Moving, deleting and naming the files of a document never loses one of them.

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { beforeEach, test } from 'node:test'
import { build } from 'esbuild'

const root = new URL('../../src/renderer/src/', import.meta.url).pathname
// The code under test is real; the screen, the stores and the editor are not.
const REAL = ['documentFileMenu', 'documentFiles', 'ownFiles', 'undoDelete', 'treeActions']
const imported = [
  ...new Set(
    ['services/document/documentFileMenu', 'services/document/undoDelete', 'utils/treeActions']
      .flatMap((file) => [
        ...fs.readFileSync(`${root}${file}.ts`, 'utf8').matchAll(/^import .*?\{([^}]*)\} from/gms)
      ])
      .flatMap(([, names]) => names.split(','))
      .map((name) => name.trim())
      .filter((name) => /^[\w$]+$/.test(name))
  )
]
const stubs = {
  name: 'stubs',
  setup(builder) {
    builder.onResolve({ filter: /.*/ }, ({ path: wanted, kind }) =>
      kind === 'entry-point' || REAL.includes(wanted.split('/').pop())
        ? undefined
        : { path: wanted, namespace: 'stub' }
    )
    builder.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path: wanted }) => ({
      contents: `const stub = (name) => globalThis.stubOf(name)
        export default stub(${JSON.stringify(wanted.split('/').pop())})
        ${imported.map((name) => `export const ${name} = stub('${name}')`).join('\n')}`
    }))
  }
}
const { outputFiles } = await build({
  stdin: {
    contents: `export * from './services/document/documentFileMenu'`,
    resolveDir: root,
    loader: 'ts'
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  plugins: [stubs]
})

let pending = async () => {}
let undo = null
const fresh = []
const nothing = () => undefined
const store = { set: nothing, update: nothing, subscribe: () => nothing }
const known = {
  nodeApi: { path, fs, fsPromises: fs.promises },
  Utils: {
    DOCUMENT_FILE_EXTENSION: '.html',
    MAIN_DOCUMENT_FILE: 'index.html',
    flushPendingWrites: () => pending()
  },
  _$_documentEditorsList: { ...store, getList: () => [], getActiveSync: () => null },
  _$_recentDocuments: store,
  get: () => (text) => text,
  namesIn: (folder) => fs.promises.readdir(folder),
  replaceTextFromFile: (file) => fresh.push(file),
  'svelte-hot-french-toast': (_component, { props }) => (undo = props.undo)
}
globalThis.stubOf = (name) => known[name] ?? (async () => {})
const { moveInto, deleteChildren } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
)

let folder
const at = (...parts) => path.join(folder, ...parts)
const write = (name, text) => {
  fs.mkdirSync(path.dirname(at(name)), { recursive: true })
  fs.writeFileSync(at(name), text)
}
const read = (name) => fs.readFileSync(at(name), 'utf8')
const item = (name) => ({ name: path.basename(name), path: at(name), isFolder: false })

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'dynadoc-files-'))
  pending = async () => {}
  undo = null
  fresh.length = 0
})

test('of two files of one name, the second one is not moved over the first', async () => {
  write('a/notes.txt', 'first')
  write('b/notes.txt', 'second')
  write('c/keep.txt', '')
  await moveInto(at('c'), [item('a/notes.txt'), item('b/notes.txt')])
  assert.equal(read('c/notes.txt'), 'first')
  assert.equal(read('b/notes.txt'), 'second')
})

test('undo gives back what was typed just before a delete', async () => {
  for (const names of [['a.html'], ['a.html', 'b.html']]) {
    for (const name of names) write(name, 'old')
    pending = async () => fs.existsSync(at('a.html')) && write('a.html', 'just typed')
    await deleteChildren(names.map(item))
    assert.equal(fs.existsSync(at('a.html')), false)
    await undo()
    assert.equal(read('a.html'), 'just typed')
  }
})

test('deleting a page leaves the files of the user that are named like a translation', async () => {
  write('data.html', 'page')
  write('data.fr.json', JSON.stringify({ type: 'doc', content: [] }))
  write('data.raw.json', '[1, 2]')
  write('data.big.json', '{"type":"table"}')
  await deleteChildren([item('data.html')])
  assert.deepEqual(fs.readdirSync(folder).sort(), ['data.big.json', 'data.raw.json'])
})

test('a translation is never written over a file of the user', async () => {
  const { outputFiles } = await build({
    entryPoints: [`${root}extensions/tiptap/CustomTranslationExtension/utils/utils.ts`],
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
    plugins: [stubs]
  })
  const { saveTranslationBatch } = await import(
    `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
  )
  const written = []
  known.Utils.saveToFileDebounced = (file) => written.push(path.basename(file))
  write('data.raw.json', '{"mine":1}')
  write('data.fr.json', JSON.stringify({ type: 'doc', content: [] }))
  const save = (name) => {
    const json = { type: 'paragraph', attrs: { uuid: 'a' } }
    return saveTranslationBatch([['a', { json, translatedFilePath: at(name) }]])
  }
  assert.equal(save('data.raw.json').success, false)
  assert.equal(save('data.fr.json').success, true)
  assert.deepEqual(written, ['data.fr.json'])
})

test('a page that takes another place is read from its file', async () => {
  write('Notes.html', 'new')
  write('c/keep.txt', '')
  await moveInto(at('c'), [item('Notes.html')])
  assert.ok(fresh.includes(at('c', 'Notes.html')))
})

test('an upload that is going on does not bring back a file that was renamed', async () => {
  const { outputFiles } = await build({
    entryPoints: [`${root}lib/api/web/folderSync.ts`],
    bundle: true,
    format: 'esm',
    write: false
  })
  const { forEachFile, leavePlace } = await import(
    `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
  )
  const done = []
  let finish
  const sync = forEachFile(
    ['home/a.html', 'home/b.html', 'home/c/d.html', '/home/cc.html'],
    (file) => {
      if (file !== 'home/a.html') return Promise.resolve(done.push(file))
      return new Promise((resolve) => (finish = () => resolve(done.push(file))))
    }
  )
  const left = Promise.all([
    leavePlace('home/a.html'),
    leavePlace('/home/b.html'),
    leavePlace('home/c')
  ])
  left.then(() => done.push('renamed'))
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(done, [])
  finish()
  await Promise.all([left, sync])
  assert.deepEqual([...done].sort(), ['/home/cc.html', 'home/a.html', 'renamed'])
  assert.equal(done[0], 'home/a.html')
})
