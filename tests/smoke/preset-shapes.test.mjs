import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const { outputFiles } = await build({
  stdin: {
    contents: `export * from './presetGeometry'; export * from './catalogue'; export { PRESETS } from './presetDefinitions'`,
    resolveDir: 'src/renderer/src/extensions/tiptap/CustomShapeExtension/geometry',
    loader: 'ts'
  },
  bundle: true,
  format: 'esm',
  write: false
})
const { geometryOf, PRESETS, SHAPE_GROUPS } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`
)

const names = Object.keys(PRESETS)
const numbers = (d) => (d.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number)

test('every shape of the gallery can be drawn, at any size', () => {
  const shapes = SHAPE_GROUPS.flatMap((group) => group.shapes)
  assert.ok(shapes.length > 150)
  assert.equal(new Set(shapes.map(({ id }) => id)).size, shapes.length)
  for (const { preset } of shapes) assert.ok(names.includes(preset), preset)
  for (const name of names) {
    for (const [width, height] of [
      [120, 80],
      [40, 300],
      [1, 1],
      [200, 0]
    ]) {
      const { paths, textBox, handles } = geometryOf(name, width, height)
      assert.ok(paths.length, name)
      for (const { d } of paths) {
        assert.match(d, /^M/, name)
        assert.doesNotMatch(d, /NaN|Infinity|undefined/, `${name} ${width}x${height}`)
      }
      for (const value of [...Object.values(textBox), ...handles.flatMap(({ x, y }) => [x, y])])
        assert.ok(Number.isFinite(value), name)
    }
  }
})

test('a shape stays in its box, but for what points out of it', () => {
  for (const name of names) {
    if (/allout|onnector/.test(name)) continue
    const points = geometryOf(name, 100, 100).paths.flatMap(({ d }) =>
      d.split(/(?=[MLQCAZ])/).flatMap((part) => {
        const values = numbers(part.slice(1))
        // Where it goes, not what pulls a curve.
        return values.slice(-2)
      })
    )
    for (const value of points) assert.ok(value > -12 && value < 112, `${name}: ${value}`)
  }
})

test('a handle goes where it is pulled, and only as far as the shape allows', () => {
  const at = (name, adjustments, i = 0) => geometryOf(name, 200, 100, adjustments).handles[i]
  const round = at('roundRect', {})
  assert.ok(Math.abs(at('roundRect', round.moveTo(30, 0)).x - 30) < 0.5)
  assert.deepEqual(round.moveTo(500, 0), { adj: 50000 })
  assert.deepEqual(round.moveTo(-500, 0), { adj: 0 })
  const tip = at('wedgeRectCallout', at('wedgeRectCallout', {}).moveTo(260, -40))
  assert.ok(Math.hypot(tip.x - 260, tip.y + 40) < 1)
  // The handle of an arc turns around its middle.
  const end = at('pie', at('pie', {}).moveTo(100, 100))
  assert.ok(Math.hypot(end.x - 100, end.y - 100) < 1)
  for (const name of names) {
    for (const [i, handle] of geometryOf(name, 120, 90).handles.entries()) {
      const same = geometryOf(name, 120, 90, handle.moveTo(handle.x, handle.y)).handles[i]
      assert.ok(Math.hypot(same.x - handle.x, same.y - handle.y) < 2, `${name} ${i}`)
    }
  }
})

test('a stretched cloud is the same cloud, and its outline is closed', () => {
  for (const [width, height] of [
    [180, 120],
    [60, 300]
  ]) {
    const points = numbers(geometryOf('cloud', width, height).paths[0].d)
    const gap = Math.hypot(
      (points[0] - points.at(-2)) / width,
      (points[1] - points.at(-1)) / height
    )
    assert.ok(gap < 0.01, `${width}x${height}: ${gap}`)
  }
})
