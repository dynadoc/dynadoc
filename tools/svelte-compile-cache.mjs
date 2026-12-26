/**
 * Keeps compiled Svelte components between runs of the dev servers.
 *
 * Why this exists
 *   Vite holds what it compiles in memory, so every `npm run dev` compiled the
 *   whole home screen again, and then every editor component, on the dev
 *   server's only thread. That was most of the launch: about nine tenths of the
 *   server's busy time, for sources that had not changed since the last run.
 *
 * What it does
 *   Wraps the compile steps of vite-plugin-svelte. The result of compiling a file
 *   depends on its code, the compiler's version and its options, so those form
 *   the key, and one result is stored per source file in node_modules/.cache.
 *   A file that changed is compiled as usual and replaces its stored result.
 *
 *   Dev servers only. A build compiles everything, as before.
 *
 *   Compiler warnings are printed when a file is compiled, so an unchanged file
 *   does not repeat them on each start. Deleting node_modules/.cache/dynadoc
 *   brings them all back.
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type --
   plain .mjs: there is no type annotation syntax to satisfy this rule here. */

import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CACHE_DIR = path.join(ROOT, 'node_modules/.cache/dynadoc/svelte')
const COMPILE_STEPS = ['vite-plugin-svelte:compile', 'vite-plugin-svelte:compile-module']

const hash = (...parts) => {
  const sum = createHash('sha256')
  for (const part of parts) sum.update(part).update('\0')
  return sum.digest('hex')
}

// What decides the output besides the file itself: the two packages that compile
// it and the project's Svelte settings.
const compilerSetup = () =>
  [
    'node_modules/svelte/package.json',
    'node_modules/@sveltejs/vite-plugin-svelte/package.json',
    'svelte.config.mjs'
  ].map((file) => readFileSync(path.join(ROOT, file)))

async function readResult(file, key) {
  try {
    const stored = JSON.parse(await fs.readFile(file, 'utf8'))
    return stored.key === key ? stored.result : null
  } catch {
    // Not compiled before, or a file that was cut short: compile it.
    return null
  }
}

async function storeResult(file, key, result) {
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true })
    // Renamed into place so that a second dev server never reads half a file.
    const partial = `${file}.${process.pid}`
    await fs.writeFile(partial, JSON.stringify({ key, result }))
    await fs.rename(partial, file)
  } catch (error) {
    console.warn('[svelte-compile-cache] a result could not be saved:', error)
  }
}

/**
 * @param {import('vite').Plugin[]} plugins what `svelte(options)` returned
 * @param {object} options the same options, which take part in the key
 */
export function cacheSvelteCompile(plugins, options) {
  let setup = null

  for (const plugin of plugins) {
    if (!COMPILE_STEPS.includes(plugin.name)) continue
    const compile = plugin.transform.handler
    plugin.transform.handler = async function (code, id) {
      if (setup === null) return compile.call(this, code, id)
      const { consumer } = this.environment.config
      const key = hash(setup, plugin.name, consumer, id, code)
      const file = path.join(CACHE_DIR, `${hash(plugin.name, consumer, id).slice(0, 32)}.json`)

      const stored = await readResult(file, key)
      if (stored) return stored
      const result = await compile.call(this, code, id)
      if (result) void storeResult(file, key, result)
      return result
    }
  }

  return [
    ...plugins,
    {
      name: 'ddoc-svelte-compile-cache',
      apply: 'serve',
      configResolved(config) {
        setup = hash(...compilerSetup(), JSON.stringify(options), String(config.isProduction))
      }
    }
  ]
}
