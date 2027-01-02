/**
 * Writes the table of the preset shapes of Office files from their public definition
 * (ECMA-376, part 1, presetShapeDefinitions.xml).
 *
 *   node scripts/build-preset-shapes.mjs presetShapeDefinitions.xml
 */
import { readFileSync, writeFileSync } from 'node:fs'

const OUT = 'src/renderer/src/extensions/tiptap/CustomShapeExtension/geometry/presetDefinitions.ts'
const xml = readFileSync(process.argv[2], 'utf8')
  .split('<!--')
  .map((part, i) => (i ? part.slice(part.indexOf('-->') + 3) : part))
  .join('')

const attrs = (tag) =>
  Object.fromEntries(
    [...tag.matchAll(/([\w:]+)="([^"]*)"/g)].map(([, name, value]) => [name, value])
  )
const section = (text, name) =>
  new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(text)?.[1] ?? ''
const guides = (text) =>
  [...text.matchAll(/<gd\s[^>]*>/g)].map(([tag]) => {
    const { name, fmla } = attrs(tag)
    return [name, fmla.trim().replace(/\s+/g, ' ')]
  })
const points = (text) =>
  [...text.matchAll(/<pt\s[^>]*>/g)].map(([tag]) => attrs(tag)).flatMap(({ x, y }) => [x, y])

const COMMANDS = { moveTo: 'M', lnTo: 'L', quadBezTo: 'Q', cubicBezTo: 'C' }

function path(tag, body) {
  const { w = '', h = '', fill = '', stroke = '' } = attrs(tag)
  const commands = []
  for (const [whole, name] of body.matchAll(
    /<(moveTo|lnTo|quadBezTo|cubicBezTo)\b[\s\S]*?<\/\1>|<arcTo\b[^>]*>|<close\b[^>]*>/g
  )) {
    if (name) commands.push([COMMANDS[name], ...points(whole)].join(' '))
    else if (whole.startsWith('<close')) commands.push('Z')
    else {
      const { wR, hR, stAng, swAng } = attrs(whole)
      commands.push(['A', wR, hR, stAng, swAng].join(' '))
    }
  }
  return `${[w, h, fill === 'norm' ? '' : fill, stroke === 'false' || stroke === '0' ? 0 : ''].join(',')}:${commands.join(' ')}`
}

const shapes = {}
const root = xml.slice(xml.indexOf('<presetShapeDefinitons>') + 23)
for (const [, name, body] of root.matchAll(/<(\w+)>([\s\S]*?)<\/\1>/g)) {
  const handles = [
    ...section(body, 'ahLst').matchAll(/<(ahXY|ahPolar)\b[^>]*>[\s\S]*?<\/\1>/g)
  ].map(([whole, kind]) => {
    const at = attrs(/<ah\w+[^>]*>/.exec(whole)[0])
    const pos = attrs(/<pos[^>]*>/.exec(whole)[0])
    const names =
      kind === 'ahXY'
        ? ['gdRefX', 'minX', 'maxX', 'gdRefY', 'minY', 'maxY']
        : ['gdRefR', 'minR', 'maxR', 'gdRefAng', 'minAng', 'maxAng']
    // A slip of the definition: the handle of two stars is limited by a length.
    for (const n of ['maxX', 'maxY']) if (at[n] === 'ssd2') at[n] = '50000'
    return [kind === 'ahXY' ? 'xy' : 'polar', ...names.map((n) => at[n] || '-'), pos.x, pos.y].join(
      ' '
    )
  })
  const rect = attrs(/<rect\b[^>]*>/.exec(body)?.[0] ?? '')
  const paths = [...section(body, 'pathLst').matchAll(/<path\b([^>]*)>([\s\S]*?)<\/path>/g)]
  shapes[name] = [
    guides(section(body, 'avLst'))
      .map(([id, f]) => `${id} ${f.replace(/^val /, '')}`)
      .join(';'),
    guides(section(body, 'gdLst'))
      .map(([id, f]) => `${id} ${f}`)
      .join(';'),
    handles.join(';'),
    [rect.l ?? 'l', rect.t ?? 't', rect.r ?? 'r', rect.b ?? 'b'].join(' '),
    paths.map(([, tag, inside]) => path(tag, inside)).join(';')
  ].join('|')
}

const lines = Object.entries(shapes).map(([name, value]) => `  ${name}: '${value}'`)
writeFileSync(
  OUT,
  `// Written by scripts/build-preset-shapes.mjs from presetShapeDefinitions.xml (ECMA-376, part 1).
// For each shape: its adjustments | its formulas | its handles | the box of its text | its paths.
/* eslint-disable */
// prettier-ignore
export const PRESETS: Record<string, string> = {
${lines.join(',\n')}
}
`
)
console.log(`${lines.length} shapes`)
