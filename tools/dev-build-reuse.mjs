/**
 * Lets `electron-vite dev` skip building the main process and the preload scripts
 * when nothing they are made of has changed since the last run.
 *
 * Why this exists
 *   Electron starts only after both are built, and they were built again on every
 *   `npm run dev`. Most runs follow a change to the renderer, or no change.
 *
 * What it does
 *   After a dev build, a stamp in its output folder lists every source file that
 *   went into it and every file that came out, with size and modification time.
 *   While all of them match, the target is left out of the config and
 *   electron-vite starts Electron on the output that is already there. A production
 *   build empties the folder, stamp included, so its output is never reused.
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const STAMP = '.dev-build.json'

const stampOf = (file) => {
  const stat = fs.statSync(file, { throwIfNoEntry: false })
  return stat?.isFile() ? `${stat.size}:${stat.mtimeMs}` : null
}
const stampAll = (files) => Object.fromEntries(files.map((file) => [file, stampOf(file)]))
const allMatch = (stamps) =>
  Object.entries(stamps).every(([file, stamp]) => stampOf(file) === stamp)

// `--mode staging`, `--mode=staging` or `-m staging`: it picks the .env files.
function modeOf(args) {
  const at = args.findIndex((arg) => /^(--mode|-m)(=|$)/.test(arg))
  if (at === -1) return null
  return args[at].includes('=') ? args[at].split('=')[1] : args[at + 1]
}

// What decides the output besides the sources: the build configuration, the
// installed packages, the mode and the variables Vite may write into the code.
function setupKey(args) {
  const env = Object.entries(process.env).filter(([name]) => /VITE_|^NODE_ENV$/.test(name))
  const files = [
    'electron.vite.config.ts',
    'vite.alias.ts',
    'package.json',
    'package-lock.json',
    ...fs.readdirSync(ROOT).filter((name) => name.startsWith('.env'))
  ]
  const stamps = files.map((name) => [name, stampOf(path.join(ROOT, name))])
  return createHash('sha256')
    .update(JSON.stringify([env.sort(), stamps, modeOf(args)]))
    .digest('hex')
}

function isCurrent(stampFile, key) {
  try {
    const stamp = JSON.parse(fs.readFileSync(stampFile, 'utf8'))
    return stamp.key === key && allMatch(stamp.sources) && allMatch(stamp.outputs)
  } catch {
    return false
  }
}

/**
 * @param {'main' | 'preload'} target
 * @param {import('vite').UserConfig} config
 * @returns the config, or undefined when the last dev build can be used as it is
 */
export function reuseDevBuild(target, config) {
  const args = process.argv.slice(2)
  const builds = args.some((arg) => arg === 'build' || arg === 'preview')
  // `--watch` needs the build to run, or there is nothing to watch.
  if (builds || args.includes('-w') || args.includes('--watch')) return config

  const startedAt = Date.now()
  const stampFile = path.join(ROOT, 'out', target, STAMP)
  const key = setupKey(args)
  if (isCurrent(stampFile, key)) return undefined

  return {
    ...config,
    plugins: [
      ...config.plugins,
      {
        name: 'ddoc-dev-build-stamp',
        writeBundle({ dir }, bundle) {
          const sources = [...this.getModuleIds()]
            .map((id) => id.replace(/[?#].*$/, ''))
            .filter((id) => path.isAbsolute(id) && stampOf(id) !== null)
          // Saved while this build was running: it may hold the older version.
          if (sources.some((file) => fs.statSync(file).mtimeMs >= startedAt)) return
          const outputs = Object.keys(bundle).map((name) => path.join(dir, name))
          fs.writeFileSync(
            stampFile,
            JSON.stringify({ key, sources: stampAll(sources), outputs: stampAll(outputs) })
          )
        }
      }
    ]
  }
}
