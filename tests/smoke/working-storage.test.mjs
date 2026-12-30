#!/usr/bin/env node
// The private folder of the working copies: writes in one step, frees only what
// can be made again.
//
// Usage
//   npm run test:smoke:working-storage

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const work = fs.mkdtempSync(path.join(tmpdir(), 'ddoc-working-storage-'))
const at = (...parts) => path.join(work, ...parts)
const write = (file, content) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}
let failures = 0
function check(name, actual, expected = true) {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)]
  if (a === b) return console.log(`[working-storage]   ok    ${name}`)
  failures += 1
  console.error(`[working-storage]   FAIL  ${name}\n          expected ${b}, got ${a}`)
}

const bundle = at('storage.cjs')
write(
  at('entry.ts'),
  `export * from ${JSON.stringify(path.join(repoRoot, 'src/main/utils/workingStorage'))}
   export { default as Utils } from ${JSON.stringify(path.join(repoRoot, 'src/main/utils/Utils'))}`
)
const built = spawnSync(
  path.join(repoRoot, 'node_modules/.bin/esbuild'),
  [at('entry.ts'), '--bundle', '--platform=node', '--format=cjs', `--outfile=${bundle}`],
  { encoding: 'utf8', shell: process.platform === 'win32' }
)
if (built.status !== 0) throw new Error(built.stderr || String(built.error))

const DAY = 24 * 60 * 60 * 1000
const ids = [1, 2, 3, 4, 5, 6].map((n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`)

try {
  const { cleanWorkingStorage, ensurePrivateFolder, isDocumentId, writeWorkingFile, Utils } =
    createRequire(import.meta.url)(bundle)
  const root = at('root')
  await ensurePrivateFolder(root)
  if (process.platform !== 'win32') {
    check('only the user can enter the folder', fs.statSync(root).mode & 0o777, 0o700)
  }
  check(
    'an ID that is a path is not an ID',
    [isDocumentId('../../x'), isDocumentId(ids[0])],
    [false, true]
  )

  // --- writing
  const page = path.join(root, ids[0], 'New', 'index.html')
  write(page, 'old')
  await writeWorkingFile(root, page, 'new é', 'utf-8')
  check('a file is written', fs.readFileSync(page, 'utf8'), 'new é')
  check('nothing is left beside it', fs.readdirSync(path.dirname(page)), ['index.html'])
  check('nor where it was made', fs.readdirSync(path.join(root, '.writing')), [])
  const missing = await writeWorkingFile(root, path.join(root, 'no/such.html'), 'x').then(
    () => '',
    (error) => error.code
  )
  check('a missing folder is an error', missing, 'ENOENT')

  // A process killed while it writes: the file is one of the contents, whole.
  const big = path.join(root, ids[0], 'New', 'big.html')
  const sizes = new Set()
  write(big, 'a'.repeat(4_000_000))
  for (let i = 0; i < 12; i += 1) {
    const child = spawn(process.execPath, [
      '-e',
      `const s=require(${JSON.stringify(bundle)});(async()=>{for(let i=0;;i++)await s.writeWorkingFile(${JSON.stringify(root)},${JSON.stringify(big)},String.fromCharCode(97+i%26).repeat(4e6))})()`
    ])
    await new Promise((resolve) => setTimeout(resolve, 90 + i * 9))
    child.kill('SIGKILL')
    await new Promise((resolve) => child.once('exit', resolve))
    const text = fs.readFileSync(big, 'utf8')
    sizes.add(`${text.length}${text === text[0].repeat(text.length) ? '' : ' mixed'}`)
  }
  check('a crash never leaves a part of a file', [...sizes], ['4000000'])
  fs.rmSync(big)

  // --- unpacking for the first time
  const seed = at('seed')
  write(path.join(seed, 'index.html'), '<p>Saved.</p>')
  write(path.join(seed, 'index.info.json'), JSON.stringify({ uuid: ids[1] }))
  write(path.join(seed, 'assets/a.css'), 'p{}')
  const longName = 'n'.repeat(248)
  const saved = at(`${longName}.xddoc`)
  await Utils.ddocify(null, seed, saved)
  const longCopy = path.join(root, ids[1], longName)
  await Utils.unddocify(null, saved, longCopy)
  check('the longest names can be saved and opened', fs.readdirSync(path.dirname(longCopy)), [
    longName
  ])

  // --- cleaning
  const file = at('Report.xddoc')
  await Utils.ddocify(null, seed, file)
  const copyOf = async (id, name = 'Report') => {
    const folder = path.join(root, id, name)
    await Utils.unddocify(null, file, folder)
    return folder
  }
  const same = await copyOf(ids[2])
  const edited = await copyOf(ids[3])
  const inUse = await copyOf(ids[4])
  const added = await copyOf(ids[5])
  await new Promise((resolve) => setTimeout(resolve, 20))
  fs.writeFileSync(path.join(edited, 'index.html'), '<p>Other.</p>')
  // As opening a document does: written again, with the same content.
  fs.writeFileSync(path.join(same, 'index.html'), '<p>Saved.</p>')
  fs.writeFileSync(
    path.join(same, 'index.info.json'),
    JSON.stringify({ uuid: ids[1], updatedAt: '2026-01-01', systemInfo: null })
  )
  write(path.join(added, 'assets/new.css'), 'a{}')
  write(path.join(root, '.writing', 'old'), 'x')
  write(path.join(root, ids[2], '.1-a.unpack', 'index.html'), 'x')
  const isInUse = (folder) => folder === inUse
  const soon = await cleanWorkingStorage(root, isInUse)
  check('nothing goes while it is recent', soon, [])
  const later = Date.now() + 31 * DAY
  const removed = await cleanWorkingStorage(root, isInUse, later)
  check('an unused copy of a saved file goes', removed.includes(same) && !fs.existsSync(same))
  check(
    'changes that were not saved stay',
    [fs.existsSync(edited), fs.existsSync(added)],
    [true, true]
  )
  check('so does an open document', fs.existsSync(inUse))
  check('and one that was never saved', fs.readFileSync(page, 'utf8'), 'new é')
  check(
    'leftovers go',
    [fs.existsSync(path.join(root, '.writing', 'old')), fs.existsSync(path.join(root, ids[2]))],
    [false, false]
  )
  fs.rmSync(file)
  await cleanWorkingStorage(root, () => false, later)
  check('a copy whose file is gone stays', fs.existsSync(inUse))

  if (failures > 0) {
    console.error(`\n[working-storage] FAIL: ${failures} check(s) failed\n`)
    process.exitCode = 1
  } else console.log('[working-storage] OK')
} finally {
  fs.rmSync(work, { recursive: true, force: true })
}
