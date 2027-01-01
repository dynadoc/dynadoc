// The list of recent documents and the count of words of the File menu.
import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'

const load = async (file) => {
  const { outputFiles } = await build({
    entryPoints: [file],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral'
  })
  return import(
    `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
  )
}
const recent = await load('src/renderer/src/services/file/recentDocuments.ts')
const { countText } = await load('src/renderer/src/services/file/countText.ts')

const cacheDir = '/home/me/.cache/dynadoc'
const entry = (change) => ({ id: '1', name: 'Budget', path: '/docs/Budget.xddoc', ...change })

test('a document is shown by the file the user knows, not by its working copy', () => {
  const row = recent.toRow(
    entry({ path: `${cacheDir}/docs/Budget/index.html`, parentPath: '/docs/Budget.xddoc' }),
    { cacheDir }
  )
  assert.equal(row.name, 'Budget.xddoc')
  assert.equal(row.folder, '/docs')
  assert.equal(row.place, 'disk')
})

test('a document that was never saved has a name and no folder', () => {
  const row = recent.toRow(
    entry({ name: 'New Document', path: `${cacheDir}/u1/New Document/index.html` }),
    { cacheDir }
  )
  assert.deepEqual([row.name, row.folder, row.place], ['New Document', '', 'unsaved'])
})

test('an imported Word file is shown by its own name', () => {
  const folder = `${cacheDir}/docs/Letter`
  const row = recent.toRow(
    entry({ path: `${folder}/index.html`, parentPath: folder, sourcePath: '/docs/Letter.docx' }),
    { cacheDir }
  )
  assert.deepEqual([row.name, row.folder, row.place], ['Letter.docx', '/docs', 'disk'])
})

test('a file inside a document keeps its own name', () => {
  const path = `${cacheDir}/docs/Budget/assets/photo.png`
  assert.equal(recent.userPath({ path, parentPath: '/docs/Budget.xddoc' }), path)
})

test('Windows paths', () => {
  const row = recent.toRow(entry({ path: 'C:\\docs\\Plan.docx' }), { cacheDir: 'C:\\cache' })
  assert.deepEqual([row.name, row.folder, row.kind], ['Plan.docx', 'C:\\docs', 'document'])
})

test('the kind comes from the content, then from the file', () => {
  const kind = (change) => recent.kindOf(entry(change))
  assert.equal(kind({ contentType: 'sheet' }), 'sheet')
  assert.equal(kind({ path: '/a/b.pptx' }), 'slide')
  assert.equal(kind({ path: '/a/b.sddoc', contentType: 'sheet' }), 'secured')
  assert.equal(kind({ path: '/a/b.zip' }), 'other')
})

test('documents are grouped by day, pinned first, newest first', () => {
  const now = new Date(2027, 0, 1, 9)
  const at = (id, when, pinned = false) =>
    recent.toRow(entry({ id, openedAt: when?.toISOString() }), { pinned })
  const groups = recent.groupRecent(
    [
      at('old', new Date(2026, 10, 1)),
      at('never', null),
      at('late', new Date(2026, 11, 31, 23, 59)),
      at('now1', new Date(2027, 0, 1, 0, 1)),
      at('now2', new Date(2027, 0, 1, 8)),
      at('week', new Date(2026, 11, 26, 1)),
      at('pin', new Date(2026, 5, 1), true)
    ],
    now
  )
  assert.deepEqual(
    groups.map((group) => [group.id, ...group.rows.map((row) => row.entry.id)]),
    [
      ['pinned', 'pin'],
      ['today', 'now2', 'now1'],
      ['yesterday', 'late'],
      ['week', 'week'],
      ['older', 'old', 'never']
    ]
  )
})

test('search looks at the name and the folder, without accents', () => {
  const rows = [
    recent.toRow(entry({ id: 'a', path: '/projets/2026/Résumé.xddoc' })),
    recent.toRow(entry({ id: 'b', path: '/projets/2025/Budget.xddoc' }))
  ]
  const found = (query) => recent.searchRecent(rows, query).map((row) => row.entry.id)
  assert.deepEqual(found('resume 2026'), ['a'])
  assert.deepEqual(found('projets'), ['a', 'b'])
  assert.deepEqual(found('  '), ['a', 'b'])
  assert.deepEqual(found('budget 2026'), [])
})

test('words are counted in every language', () => {
  assert.deepEqual(countText('Hello, big world\nagain', 'en'), { words: 4, characters: 21 })
  assert.equal(countText('私は学生です', 'ja').words, 4)
  assert.deepEqual(countText('', 'en'), { words: 0, characters: 0 })
  assert.equal(countText('👍🏽', 'en').words, 0)
})
