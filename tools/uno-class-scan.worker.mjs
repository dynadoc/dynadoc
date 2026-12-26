// The worker half of uno-class-scan.mjs. A file of its own because uno.config.ts
// imports that one, and this one loads uno.config.ts.

import { createGenerator } from '@unocss/core'
import { loadConfig } from '@unocss/config'
import fs from 'node:fs'
import path from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'

const { root, configFile, sources, files } = workerData

const { config } = await loadConfig(root, configFile)
const uno = await createGenerator(config)
const isClass = new Map()
const found = {}

for (const name of files) {
  const file = path.join(sources, name)
  const code = fs.readFileSync(file, 'utf8')
  found[name] = []
  for (const word of await uno.applyExtractors(code, file, new Set())) {
    if (!isClass.has(word)) isClass.set(word, Boolean(await uno.parseToken(word)))
    if (isClass.get(word)) found[name].push(word)
  }
}

parentPort.postMessage(found)
