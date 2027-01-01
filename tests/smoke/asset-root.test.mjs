#!/usr/bin/env node
// Checks where a document keeps its assets (src/renderer/src/utils/assetRoot.ts)
// and how an asset file gets a free name there (src/renderer/src/utils/uniqueName.ts)
// and is listed (src/renderer/src/utils/assetFiles.ts).
//
// Why this exists
//   #149: on the web every Design document read and wrote the same file,
//   `assets/design/design.json` at the drive root. The asset folder was
//   resolved relative to the cache directory (`cache`), which a web document
//   (`drive/home/...`) is not under, and the result climbed out to the drive
//   root. The same helper serves slides and sheets. And the file name never
//   moved past `design.json`: the web `fs:readdir` answers entry objects, which
//   the name picker read as "[object Object]".
//   #70: the expiry badges looked for a document's .config.json and .info.json
//   the same way, and read them at the drive root.
//
// Usage
//   npm run test:smoke:asset-root

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..')
const SOURCE = path.join(repoRoot, 'src', 'renderer', 'src', 'utils', 'assetRoot.ts')
const UNIQUE_NAME = path.join(repoRoot, 'src', 'renderer', 'src', 'utils', 'uniqueName.ts')
const ASSET_FILES = path.join(repoRoot, 'src', 'renderer', 'src', 'utils', 'assetFiles.ts')

const log = (...args) => console.log('[asset-root]', ...args)
let failures = 0

function check(name, actual, expected) {
  if (actual === expected) {
    log(`  ok    ${name}`)
  } else {
    failures += 1
    console.error(`  FAIL  ${name}\n          expected ${expected}, got ${actual}`)
  }
}

const work = mkdtempSync(path.join(tmpdir(), 'ddoc-asset-root-'))
try {
  const esbuild = path.join(repoRoot, 'node_modules', '.bin', 'esbuild')
  const compile = async (source, name) => {
    const compiled = path.join(work, name)
    const build = spawnSync(
      esbuild,
      [source, '--bundle', '--platform=neutral', '--format=esm', `--outfile=${compiled}`],
      { encoding: 'utf8' }
    )
    if (build.status !== 0) {
      console.error(`[asset-root] FAIL: could not compile\n${build.stdout}${build.stderr}`)
      process.exit(1)
    }
    return import(`file://${compiled}`)
  }
  const { documentAssetRoot, documentSidecarLocation, isDriveRootAssetPath, copyDriveRootStore } =
    await compile(SOURCE, 'assetRoot.mjs')
  const { pickUniqueName, directoryEntryName } = await compile(UNIQUE_NAME, 'uniqueName.mjs')
  const { assetFilePaths } = await compile(ASSET_FILES, 'assetFiles.mjs')

  // What a web document got before the fix: the desktop fallback
  // (getFileRootFromBaseDir), relative to `cache`, which lands on the drive root.
  const desktopFallback = (cacheDir, documentPath) => {
    const relative = path.posix.relative(cacheDir, documentPath)
    return path.posix.join(cacheDir, relative.split('/')[0])
  }
  check(
    'the old fallback returned the drive root for a web document',
    desktopFallback('cache', 'drive/home/a/New Document/index.html'),
    '.'
  )

  const web = (documentPath, isDirectory = false) =>
    documentAssetRoot({
      documentPath,
      cacheDir: 'cache',
      isDesktop: false,
      isDirectory,
      rootOutsideCache: desktopFallback
    })
  check(
    'web: the root is the folder of the main file',
    web('drive/home/0f/New Document/index.html'),
    'drive/home/0f/New Document'
  )
  check(
    'web: two documents get two roots',
    web('drive/home/0f/New Document/index.html') === web('drive/home/1a/New Document/index.html'),
    false
  )
  check(
    'web: a document folder is its own root',
    web('drive/home/0f/New Document', true),
    'drive/home/0f/New Document'
  )

  const desktop = (documentPath) =>
    documentAssetRoot({
      documentPath,
      cacheDir: '/cache',
      isDesktop: true,
      rootOutsideCache: () => 'outside'
    })
  check('desktop, in the cache: unchanged', desktop('/cache/u/Doc/index.html'), '/cache/u/Doc')
  check('desktop, outside the cache: unchanged', desktop('/elsewhere/Doc/index.html'), 'outside')
  check(
    'desktop, empty cache dir: the main file folder, as before',
    documentAssetRoot({
      documentPath: '/x/Doc/index.html',
      cacheDir: '',
      isDesktop: true,
      rootOutsideCache: () => 'outside'
    }),
    '/x/Doc'
  )

  // Where the configuration and info files of a document are read.
  const sidecar = (documentPath, { isDirectory = false, isDesktop = false } = {}) => {
    const { dir, baseName } = documentSidecarLocation({
      documentPath,
      cacheDir: isDesktop ? '/cache' : 'cache',
      isDesktop,
      isDirectory,
      rootFromCache: isDesktop ? () => '/cache/u/Doc' : desktopFallback,
      path: path.posix
    })
    return `${dir}/${baseName}.config.json`
  }
  check(
    'web: the config of a document folder is inside it',
    sidecar('home/0f/New Document', { isDirectory: true }),
    'home/0f/New Document/index.config.json'
  )
  check(
    'web: a dot in the folder name is not an extension',
    sidecar('home/0f/Plan v1.2', { isDirectory: true }),
    'home/0f/Plan v1.2/index.config.json'
  )
  check(
    'web: the config of a main file is next to it',
    sidecar('home/0f/New Document/index.html'),
    'home/0f/New Document/index.config.json'
  )
  check(
    'web: the config of a loose file has its name',
    sidecar('home/Welcome.html'),
    'home/Welcome.config.json'
  )
  check(
    'desktop: the config of a main file, unchanged',
    sidecar('/cache/u/Doc/index.html', { isDesktop: true }),
    '/cache/u/Doc/index.config.json'
  )
  check(
    'desktop: the config of a document folder is its main file one',
    sidecar('/cache/u/Doc', { isDesktop: true, isDirectory: true }),
    '/cache/u/Doc/index.config.json'
  )

  check('shared store path', isDriveRootAssetPath('assets/design/design.json', 'design'), true)
  check('shared store, ./', isDriveRootAssetPath('./assets/design/design 2.json', 'design'), true)
  check('shared store, /', isDriveRootAssetPath('/assets/design/design.json', 'design'), true)
  check(
    'a document store is not shared',
    isDriveRootAssetPath('drive/home/0f/New Document/assets/design/design.json', 'design'),
    false
  )
  check('another type', isDriveRootAssetPath('assets/sheet/sheet.json', 'design'), false)
  check('empty', isDriveRootAssetPath('', 'design'), false)

  // Moving a design off the shared drive-root store, on an in-memory drive.
  const drive = (files) => ({
    files,
    exists: async (p) => p in files,
    readFile: async (p) => files[p],
    writeFile: async (p, data) => {
      files[p] = data
    }
  })
  const own = 'home/0f/New Document/assets/design/design.json'
  const shared = 'assets/design/design.json'
  {
    const fs = drive({ [shared]: '{"updates":["a","b"]}' })
    check('move: returns the new path', await copyDriveRootStore(shared, own, 'design', fs), own)
    check('move: the copy has the shapes', fs.files[own], '{"updates":["a","b"]}')
    check('move: the shared file is untouched', fs.files[shared], '{"updates":["a","b"]}')
    const other = 'home/1a/New Document/assets/design/design.json'
    await copyDriveRootStore(shared, other, 'design', fs)
    check('move: a second design gets the same shapes too', fs.files[other], fs.files[shared])
  }
  {
    const fs = drive({})
    check('move: no shared file yet', await copyDriveRootStore(shared, own, 'design', fs), own)
    check('move: nothing written', Object.keys(fs.files).length, 0)
  }
  {
    const fs = drive({ [own]: 'x' })
    check('move: own store stays', await copyDriveRootStore(own, own + '2', 'design', fs), null)
    check('move: no target', await copyDriveRootStore(shared, null, 'design', fs), null)
    check('move: target at the root', await copyDriveRootStore(shared, shared, 'design', fs), null)
  }
  {
    // Opened again before the new src was saved: the copy made the first
    // time, edited since, is kept rather than overwritten by the shared file.
    const fs = drive({ [shared]: '{"updates":["a"]}', [own]: '{"updates":["a","edit"]}' })
    check('move again: returns the copy', await copyDriveRootStore(shared, own, 'design', fs), own)
    check('move again: edits kept', fs.files[own], '{"updates":["a","edit"]}')
  }
  {
    const failing = {
      exists: async (p) => p === shared,
      readFile: async () => {
        throw new Error('bridge down')
      },
      writeFile: async () => {}
    }
    const warn = console.warn
    console.warn = () => {}
    check(
      'move: a failed copy keeps src',
      await copyDriveRootStore(shared, own, 'design', failing),
      null
    )
    console.warn = warn
  }

  // What the web fs:readdir answers: the bridge's drive entries.
  const entry = (name) => ({ path: `x/${name}`, name, size: 1, mod_time: 0, is_dir: false })
  check('entry name, string', directoryEntryName('design.json'), 'design.json')
  check('entry name, drive entry', directoryEntryName(entry('design.json')), 'design.json')
  check(
    'free name in an empty folder',
    pickUniqueName([], 'design', '.json', ' ', null),
    'design.json'
  )
  check(
    'node readdir (strings): next name',
    pickUniqueName(['design.json'], 'design', '.json', ' ', null),
    'design 2.json'
  )
  check(
    'web readdir (entries): next name, not design.json again',
    pickUniqueName([entry('design.json'), entry('design 2.json')], 'design', '.json', ' ', null),
    'design 3.json'
  )
  check(
    'web: uuid folders do not number a new document',
    pickUniqueName([entry('0f6b8c1e-2a8e-4c55-9a3f-1e2d3c4b5a69')], 'New Document', '', ' ', null),
    'New Document'
  )

  // #165: the asset list of a document read web entries as "[object Object]".
  const dir = 'drive/home/0f/New Document/assets/slides'
  check(
    'asset paths, node readdir (strings)',
    assetFilePaths(dir, ['a.json', 'b.json'], path.posix.join).join('|'),
    `${dir}/a.json|${dir}/b.json`
  )
  check(
    'asset paths, web readdir (entries)',
    assetFilePaths(dir, [entry('a.json'), entry('b.json')], path.posix.join).join('|'),
    `${dir}/a.json|${dir}/b.json`
  )
} finally {
  rmSync(work, { recursive: true, force: true })
}

if (failures) {
  console.error(`[asset-root] ${failures} check(s) failed`)
  process.exit(1)
}
log('all checks passed')
