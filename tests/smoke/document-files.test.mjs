// The files of a document: which tabs belong together, and what files may be called.

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { build } from 'esbuild'
import { IntlMessageFormat } from 'intl-messageformat'

const root = new URL('../../', import.meta.url)
const { outputFiles } = await build({
  entryPoints: [new URL('src/renderer/src/services/document/documentFiles.ts', root).pathname],
  bundle: true,
  format: 'esm',
  write: false
})
const files = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
)

const tab = (path, cachePath, isChild = false, parentPath = '') => ({
  document: { path, cachePath, parentPath, isFilePartOfAParentDocument: () => isChild }
})
const main = tab('/home/Report.xddoc', '/cache/report')
const child = tab('/cache/report/notes/a.md', '/cache/report', true, '/home/Report.xddoc')
const other = tab('/home/Report 2.xddoc', '/cache/report-2')
const tabs = [child, other, main]

test('the tabs of one document are found by its folder', () => {
  assert.deepEqual(files.tabsOfDocument(tabs, child), [child, main])
  assert.equal(files.mainTabOf(tabs, child), main)
  assert.equal(files.mainTabOf([child, other], child), undefined)
  assert.deepEqual(files.tabsOfDocument(tabs, tab('/x.png', '')).length, 1)
})

test('the main page is taken from the folder its open files are in', () => {
  const closed = [child, other]
  assert.equal(files.childOfClosedDocument(closed, '/home/Report.xddoc'), child)
  assert.equal(files.childOfClosedDocument(closed, '/cache/report/index.html'), child)
  assert.equal(files.childOfClosedDocument(closed, '/home/Report 2.xddoc'), undefined)
  assert.equal(files.childOfClosedDocument(tabs, '/home/Report.xddoc'), undefined)
})

test('a file goes to the document that holds it, not to one named alike', () => {
  const place = files.placeOfFile(tabs, '/cache/report/new.html')
  assert.equal(place.cachePath, '/cache/report')
  assert.equal(place.parentPath, '/home/Report.xddoc')
  assert.equal(files.placeOfFile([child], '/cache/report/b.html').parentPath, '/home/Report.xddoc')
  assert.equal(files.placeOfFile(tabs, '/cache/report-3/new.html'), null)
  assert.equal(files.isInside('/cache/report', '/cache/report-2/a'), false)
  assert.equal(files.isInside('', '/a'), false)
  assert.equal(files.isInside('C:\\cache\\report', 'C:\\cache\\report\\a.html'), true)
})

test('the settings of a page follow it, those of its neighbours do not', () => {
  const folder = ['a.html', 'a.info.json', 'a.config.json', 'a.b.html', 'a.b.info.json', 'a.md']
  assert.deepEqual(files.sidecarsOf('a.html', folder), ['a.info.json', 'a.config.json'])
  assert.deepEqual(files.sidecarsOf('a.md', folder), [])
  assert.equal(files.isSidecar('a.info.json', folder), true)
  assert.equal(files.isSidecar('app.config.json', folder), false)
  const languages = ['a.html', 'a.fr.json', 'a.pt-BR.json', 'a.data.json', 'b.fr.json']
  assert.deepEqual(files.sidecarsOf('a.html', languages), ['a.fr.json', 'a.pt-BR.json'])
  assert.equal(files.isSidecar('a.fr.json', languages), true)
  assert.equal(files.isSidecar('b.fr.json', languages), false)
})

test('names that cannot be used are refused with a reason', () => {
  for (const name of ['', '  ', 'a/b', 'a:b', '.env', 'a.', 'CON', 'nul.txt', 'index.html']) {
    assert.ok(files.nameProblem(name), `"${name}" should be refused`)
  }
  for (const name of ['Chapitre 1 – été', '第1章', 'v1.2', 'notes.md', 'index.md']) {
    assert.equal(files.nameProblem(name), '', `"${name}" should be accepted`)
  }
  assert.ok(files.nameProblem('Notes.md', { siblings: ['notes.md'] }))
  assert.equal(files.nameProblem('Notes.md', { siblings: ['notes.md'], current: 'notes.md' }), '')
})

test('the type of a file survives a new name', () => {
  assert.equal(files.renamed('b', 'a.md', false), 'b.md')
  assert.equal(files.renamed('b.txt', 'a.md', false), 'b.txt')
  assert.equal(files.renamed('v1.2', 'a.html', false), 'v1.2.html')
  assert.equal(files.renamed('v1.2', 'a', true), 'v1.2')
  assert.equal(files.freeName('a.md', ['a.md', 'A 2.md']), 'a 3.md')
})

test('files of the app stay out of the way, those of the user do not', () => {
  const names = ['index.html', 'index.info.json', 'index.fr.json', 'assets', 'package.json']
  const isHidden = (name, isRoot = true) => files.isTechnical(name, names, isRoot)
  assert.deepEqual(
    names.map((name) => isHidden(name)),
    [false, true, false, true, false]
  )
  assert.equal(isHidden('assets', false), false)
  assert.equal(isHidden('undo_redo_stack.json'), true)
  assert.equal(files.translationOf('index.pt-BR.json'), 'pt-BR')
  assert.equal(files.translationOf('index.html'), '')
})

test('tabs of one name say where they are, without technical folders', () => {
  const tab = (id, documentName, documentPath, isChild = true) => ({
    id,
    title: 'Notes',
    isChild,
    documentName,
    documentPath
  })
  const one = tab('1', 'Report', '/cache/96a5/Notes.html')
  const two = tab('2', 'Budget', '/cache/0cdd/Notes.html')
  const inner = tab('3', 'Report', 'C:\\cache\\96a5\\Annexes\\Notes.html')
  assert.equal(files.tabSuffix(one, [one]), '')
  assert.equal(files.tabSuffix(one, [one, two]), 'Report')
  assert.equal(files.tabSuffix(inner, [one, inner]), 'Annexes')
})

test('names on the screen have no technical ending', () => {
  for (const [path, name] of [
    ['/x/Report/index.html', 'Report'],
    ['home/1/Report/Kid.html', 'Kid'],
    ['Kid.fr.json', 'Kid'],
    ['Report/index.fr.json', 'Report'],
    ['C:\\docs\\Budget v1.2.xddoc', 'Budget v1.2'],
    ['/x/memo.txt', 'memo.txt'],
    ['/x/data.json', 'data.json'],
    ['index.html', 'index'],
    ['', '']
  ]) {
    assert.equal(files.shownName(path), name, path)
  }
  assert.equal(files.shownPath('docs/Report/index.html'), 'docs › Report')
  assert.equal(files.shownPath('docs/Report/Kid.html'), 'docs › Report › Kid')
  assert.equal(files.shownPath('memo.txt'), 'memo.txt')
  assert.equal(files.languageName('fr', 'en'), 'French')
  assert.equal(files.languageName('not a code', 'en'), 'not a code')
})

test('every language has the same, readable messages', () => {
  const read = (language) =>
    JSON.parse(
      fs.readFileSync(new URL(`src/renderer/src/assets/locales/${language}/files.json`, root))
    )
  const keys = Object.keys(read('en'))
  for (const language of ['en', 'fr', 'ja']) {
    const messages = read(language)
    assert.deepEqual(Object.keys(messages), keys)
    for (const message of Object.values(messages)) new IntlMessageFormat(message, language)
  }
})
