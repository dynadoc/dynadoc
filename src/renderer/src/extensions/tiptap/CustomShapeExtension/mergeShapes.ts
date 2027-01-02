/** Makes one shape of several, as PowerPoint and WPS do: their outlines are added or cut. */
import type { Path, PathOp } from 'canvaskit-wasm'
import { get } from 'svelte/store'
import { _$_shapeSelection } from '../../../stores/shape.store'
import { isOpenShape, shapeOutline } from './paintShape'
import { placesOf, selectedShapes, selectShapes } from './shapeActions'
import { SHAPE_NODE, type DocShape } from './shape.types'

export type Merge = 'union' | 'combine' | 'fragment' | 'intersect' | 'subtract'

const loadKit = async (): Promise<import('canvaskit-wasm').CanvasKit> => {
  const [{ default: init }, { default: address }] = await Promise.all([
    import('canvaskit-wasm'),
    import('canvaskit-wasm/bin/canvaskit.wasm?url')
  ])
  return init({ locateFile: () => address })
}

/** From the first one to the last. The first one is cut by the others, and gives its look. */
export async function mergeSelected(how: Merge): Promise<boolean> {
  const editor = get(_$_shapeSelection)?.editor
  const ids = get(_$_shapeSelection)?.ids ?? []
  const byOrder = (id: string): number => ids.indexOf(id)
  const found = selectedShapes()
    .filter(({ shape }) => !isOpenShape(shape))
    .sort((a, b) => byOrder(a.shape.id) - byOrder(b.shape.id))
  if (!editor?.isEditable || found.length < 2) return false
  const kit = await loadKit()
  // The document may have changed while it loaded.
  if (
    editor.isDestroyed ||
    found.some(({ pos, shape }) => editor.state.doc.nodeAt(pos)?.attrs.shape !== shape)
  ) {
    return false
  }

  const placed = (path: Path, matrix: number[]): Path =>
    new kit.PathBuilder(path).transform(matrix).detachAndDelete()
  const places = placesOf(editor.view, found)
  const outlines = found.map(({ shape }, i) => {
    const { width, height, angle = 0, flipH, flipV } = shape
    const path = kit.Path.MakeFromSVGString(shapeOutline(shape, width, height)) ?? new kit.Path()
    const [cx, cy] = [width / 2, height / 2]
    return placed(
      path,
      kit.Matrix.multiply(
        kit.Matrix.translated(places[i].left, places[i].top),
        kit.Matrix.rotated((angle * Math.PI) / 180, cx, cy),
        kit.Matrix.scaled(flipH ? -1 : 1, flipV ? -1 : 1, cx, cy)
      )
    )
  })
  const cut = (a: Path, b: Path, op: PathOp): Path =>
    kit.Path.MakeFromOp(a, b, op) ?? new kit.Path()
  const { Union, XOR, Intersect, Difference } = kit.PathOp
  const ops = { union: Union, combine: XOR, intersect: Intersect, subtract: Difference }
  let pieces: Path[] = [outlines[0]]
  for (const next of outlines.slice(1)) {
    if (how !== 'fragment') pieces = [cut(pieces[0], next, ops[how])]
    else {
      let left = next
      const parts: Path[] = []
      for (const piece of pieces) {
        parts.push(cut(piece, next, Difference), cut(piece, next, Intersect))
        left = cut(left, piece, Difference)
      }
      pieces = [...parts, left]
    }
  }

  const { pos, shape: first } = found[0]
  const made = pieces.flatMap((path): DocShape[] => {
    const [left, top, right, bottom] = path.computeTightBounds()
    const [width, height] = [right - left, bottom - top]
    if (!(width > 0.5 && height > 0.5)) return []
    const d = placed(path, kit.Matrix.translated(-left, -top))
      .toSVGString()
      .replace(/-?\d+\.\d+(e-?\d+)?/g, (value) => String(Math.round(Number(value) * 100) / 100))
    const { text, angle, flipH, flipV, adjust, isTextBox, group, ...look } = first
    return [
      {
        ...look,
        // The text stays with a shape that is still one.
        ...(how !== 'fragment' && text && { text }),
        id: crypto.randomUUID(),
        x: Math.round(first.x + left - places[0].left),
        y: Math.round(first.y + top - places[0].top),
        width: Math.round(width),
        height: Math.round(height),
        path: { d, width, height }
      }
    ]
  })
  // Shapes that are apart have nothing in common: they stay as they are.
  if (!made.length) return false
  const { tr, schema } = editor.state
  const type = schema.nodes[SHAPE_NODE]
  for (const other of [...found].sort((a, b) => b.pos - a.pos)) tr.delete(other.pos, other.pos + 1)
  tr.insert(
    tr.mapping.map(pos),
    made.map((shape) => type.create({ shape }))
  )
  editor.view.dispatch(tr)
  selectShapes(
    editor,
    made.map(({ id }) => id)
  )
  return true
}
