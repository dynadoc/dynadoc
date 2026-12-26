#!/usr/bin/env node
// Checks that two writes of the same file never overlap nor land out of order.
//
// Why this exists
//   A new slide was written twice, 1 ms apart: "{}" to reserve the name, then
//   its layout. When "{}" landed last the slide was blank (#218). Many callers
//   still write without waiting, so every write goes through
//   src/renderer/src/utils/fileWriteQueue.ts.
//
// Usage
//   npm run test:smoke:file-write-queue

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildSync } from 'esbuild'

const here = path.dirname(fileURLToPath(import.meta.url))
const renderer = path.resolve(here, '..', '..', 'src', 'renderer', 'src')
const log = (...args) => console.log('[file-write-queue]', ...args)
let failures = 0

function check(name, actual, expected) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    log(`  ok    ${name}`)
    return
  }
  failures += 1
  console.error(
    `  FAIL  ${name}\n          expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
  )
}

/** A disk where each write takes the time it is given. */
function slowDisk() {
  const files = {}
  const landed = []
  const busy = new Set()
  let overlaps = 0
  const write = (file, content, ms) => async () => {
    if (busy.has(file)) overlaps += 1
    busy.add(file)
    await new Promise((resolve) => setTimeout(resolve, ms))
    files[file] = content
    landed.push(content)
    busy.delete(file)
  }
  return { files, landed, write, overlaps: () => overlaps }
}

const work = mkdtempSync(path.join(tmpdir(), 'ddoc-file-write-queue-'))
try {
  const compiled = path.join(work, 'fileWriteQueue.mjs')
  buildSync({
    entryPoints: [path.join(renderer, 'utils', 'fileWriteQueue.ts')],
    bundle: true,
    format: 'esm',
    outfile: compiled
  })
  const { queueFileWrite } = await import(pathToFileURL(compiled).href)

  {
    const disk = slowDisk()
    void queueFileWrite('slide.json', disk.write('slide.json', '{}', 40))
    await queueFileWrite('slide.json', disk.write('slide.json', 'layout', 1))
    check('a slow first write does not land over the second', disk.files, { 'slide.json': 'layout' })
    check('the two never overlap', disk.overlaps(), 0)
  }
  {
    const disk = slowDisk()
    const writes = ['1', '2', '3', '4'].map((content) =>
      queueFileWrite('design.json', disk.write('design.json', content, 10))
    )
    await writes[1]
    check('a replaced write resolves once newer content is there', disk.files['design.json'], '4')
    await Promise.all(writes)
    check('among the writes that wait, only the last runs', disk.landed, ['1', '4'])
  }
  {
    const disk = slowDisk()
    const slow = queueFileWrite('a.json', disk.write('a.json', 'a', 60))
    await queueFileWrite('b.json', disk.write('b.json', 'b', 1))
    check('another file does not wait', disk.landed, ['b'])
    await slow
  }
  {
    const disk = slowDisk()
    const failing = queueFileWrite('c.json', async () => {
      throw new Error('disk full')
    }).catch((error) => error.message)
    const next = queueFileWrite('c.json', disk.write('c.json', 'c', 1))
    check('a failed write says so', await failing, 'disk full')
    await next
    check('and the next one still runs', disk.files['c.json'], 'c')
  }
  {
    const disk = slowDisk()
    const name = 'C:/docs/d.json'
    void queueFileWrite('C:\\docs\\d.json', disk.write(name, 'old', 30))
    await queueFileWrite(name, disk.write(name, 'new', 1))
    check('the same path with other slashes has the same queue', disk.files[name], 'new')
  }

  // A direct write in one of these helpers would step around the queue.
  for (const file of [
    'utils/documentFileUtils.ts',
    'utils/EditorHelpers.ts',
    'services/conversion/officeConversion.service.ts'
  ]) {
    const source = readFileSync(path.join(renderer, file), 'utf8')
    const start = source.search(/async (function )?writeFileEnsuringDirAsync\(/)
    const body = source.slice(start, start + 1200)
    check(
      `${file} writes through the queue`,
      start !== -1 &&
        body.indexOf('queueFileWrite(') !== -1 &&
        body.indexOf('queueFileWrite(') < body.indexOf('fsPromises.writeFile('),
      true
    )
  }
} finally {
  rmSync(work, { recursive: true, force: true })
}

if (failures) {
  console.error(`[file-write-queue] ${failures} check(s) failed`)
  process.exit(1)
}
log('all checks passed')
