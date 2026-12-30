/**
 * Between the files of a working copy and the parts of a document.
 *
 *   text      `.html`: links with IDs, and encrypted passages in their own parts
 *   sheet     `.json` with the Yjs state of a spreadsheet, as bytes
 *   canvas    `.json` with a slide or a design: a Yjs state and later changes
 *
 * The Go implementation of the server does the same.
 */
import { createHash } from 'crypto'
import { damaged, POLICY_FIELDS, type ItemKind } from './format'
import { convertibleText, fromPortableLinks, toPortableLinks, type ItemLinks } from './links'
import { splitText } from './splitText'

type Fields = Record<string, unknown>
export type Place = { root: string; links: ItemLinks }

export const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex')

export const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const without = (fields: Fields, ...names: string[]): Fields =>
  Object.fromEntries(Object.entries(fields).filter(([name]) => !names.includes(name)))

export function parseFields(text: string): Fields | null {
  try {
    const value = JSON.parse(text)
    return isFields(value) ? value : null
  } catch {
    return null
  }
}

/** The bytes of a base64 text, or null when writing them again gives another text. */
function fromBase64(value: unknown): Buffer | null {
  if (typeof value !== 'string' || !value) return null
  const bytes = Buffer.from(value, 'base64')
  return bytes.toString('base64') === value ? bytes : null
}

export type Canvas = { state: Buffer | null; changes: string[]; data: Fields }

function readCanvas(text: string): Canvas | null {
  if (!text.includes('"updates"')) return null
  const fields = parseFields(text)
  if (!fields || !('snapshot' in fields)) return null
  const { snapshot, updates, ...data } = fields
  const state = fromBase64(snapshot)
  if ((snapshot !== null && !state) || !Array.isArray(updates)) return null
  return updates.every((update) => fromBase64(update)) ? { state, changes: updates, data } : null
}

export const writeCanvas = ({ state, changes, data }: Canvas): string =>
  JSON.stringify({ snapshot: state?.toString('base64') ?? null, updates: changes, ...data })

/** What a `.json` file holds: only its content tells. */
export function readJsonFile(data: Buffer): { kind: 'data' | 'sheet' | 'canvas'; canvas?: Canvas } {
  const text = convertibleText(data, 'json')
  if (text === null) return { kind: data.length > 0 ? 'sheet' : 'data' }
  const canvas = readCanvas(text)
  return canvas ? { kind: 'canvas', canvas } : { kind: 'data' }
}

/** An encrypted passage, as the editor writes it (CustomSecuredContentExtension). */
const CIPHER = 'v2:\\d{1,9}:[0-9a-f]+:[0-9a-f]+:[A-Za-z0-9+/]+={0,2}'
const PROTECTED_VALUE = new RegExp(`(\\s)value="(${CIPHER})"`, 'g')
const PLACEHOLDER = /(\s)data-protected="(p_[0-9a-f]{32})"/g
const IS_CIPHER = new RegExp(`^${CIPHER}$`)

export const protectedPart = (id: string): string => `protected/${id}.bin`

export type PortableText = { pieces: Buffer[]; passages: Map<string, Buffer> }

/** The pieces of a text as they go in the file. */
export function toPieces(data: Buffer, { root, links }: Place): PortableText {
  const passages = new Map<string, Buffer>()
  const text = convertibleText(data, 'html')
  if (text === null) return { pieces: [data], passages }
  const portable = toPortableLinks(text, root, 'html', links).replace(
    PROTECTED_VALUE,
    (_match, space: string, cipher: string) => {
      const content = Buffer.from(cipher)
      const id = `p_${sha256(content).slice(0, 32)}`
      passages.set(id, content)
      return `${space}data-protected="${id}"`
    }
  )
  return { pieces: splitText(portable).map((piece) => Buffer.from(piece)), passages }
}

/** The text of a working copy. `passages` are the ones its item lists. */
export function fromPieces(
  data: Buffer,
  { root, links }: Place,
  passages: ReadonlyMap<string, Buffer>
): Buffer | string {
  const text = convertibleText(data, 'html')
  if (text === null) return data
  const clear = text.replace(PLACEHOLDER, (match, space: string, id: string) => {
    const content = passages.get(id)?.toString('latin1')
    if (content === undefined) return match
    // It goes inside an attribute: nothing else may be written there.
    if (!IS_CIPHER.test(content)) throw damaged(`The part ${protectedPart(id)} is damaged.`)
    return `${space}value="${content}"`
  })
  return fromPortableLinks(clear, root, 'html', links)
}

/** A `.json` file whose links are converted, or its bytes. */
export function toPortableJson(data: Buffer, { root, links }: Place): Buffer {
  const text = convertibleText(data, 'json')
  return text === null ? data : Buffer.from(toPortableLinks(text, root, 'json', links))
}

export function fromPortableJson(data: Buffer, { root, links }: Place): Buffer | string {
  const text = convertibleText(data, 'json')
  return text === null ? data : fromPortableLinks(text, root, 'json', links)
}

/** "Report.html" goes with "Report.info.json" and "Report.config.json". */
export function sideFile(name: string): { base: string; side: 'info' | 'settings' } | null {
  const match = /^(.+)\.(info|config)\.json$/.exec(name)
  return match ? { base: match[1], side: match[2] === 'info' ? 'info' : 'settings' } : null
}

export const sideFileName = (textName: string, side: 'info' | 'settings'): string =>
  `${textName.replace(/\.html?$/i, '')}.${side === 'info' ? 'info' : 'config'}.json`

/** Where the user exported the document to is only true on this computer. */
export function splitSettings(settings: Fields): {
  settings: Fields
  policy: Fields
  exportPaths: Record<string, string>
} {
  const exportPaths: Record<string, string> = {}
  const rest: Fields = {}
  const policy: Fields = {}
  for (const [key, value] of Object.entries(settings)) {
    if (POLICY_FIELDS.includes(key)) policy[key] = value
    else rest[key] = value
  }
  if (Array.isArray(policy.exports)) {
    policy.exports = policy.exports.map((record) => {
      if (!isFields(record) || typeof record.outputPath !== 'string') return record
      exportPaths[String(record.id)] = record.outputPath
      return { ...record, outputPath: record.outputPath.split(/[\\/]/).pop() }
    })
  }
  return { settings: rest, policy, exportPaths }
}

export function joinSettings(
  settings: Fields,
  policy: Fields,
  exportPaths: Record<string, string>
): Fields {
  const joined = { ...settings, ...policy }
  if (Array.isArray(joined.exports)) {
    joined.exports = joined.exports.map((record) => {
      const known = isFields(record) ? exportPaths[String(record.id)] : undefined
      return known ? { ...record, outputPath: known } : record
    })
  }
  return joined
}

export const requirementOf = (kind: ItemKind): string =>
  kind === 'text' || kind === 'sheet' || kind === 'canvas' ? `${kind}/1` : 'tree/1'
