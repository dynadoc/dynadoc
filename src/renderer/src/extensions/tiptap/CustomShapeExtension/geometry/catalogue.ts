/** The shapes of the gallery, in the groups and the order people know from Office programs. */

export interface ShapeKind {
  id: string
  name: string
  /** The preset it is drawn with. */
  preset: string
  /** A line: nothing inside, and drawn from one end to the other. */
  isLine?: boolean
  start?: LineEnd
  end?: LineEnd
  /** Made of the points the pointer goes through. */
  freehand?: 'scribble' | 'polygon' | 'curve'
  isTextBox?: boolean
  /** Its size when it is not drawn by hand, if it is not a square. */
  size?: [number, number]
}

export type LineEnd = 'none' | 'arrow' | 'triangle' | 'stealth' | 'diamond' | 'oval'

export interface ShapeGroup {
  id: string
  name: string
  shapes: ShapeKind[]
}

const line = (
  id: string,
  name: string,
  preset: string,
  rest: Partial<ShapeKind> = {}
): ShapeKind => ({
  id,
  name,
  preset,
  isLine: true,
  size: preset === 'line' ? [160, 0] : [140, 90],
  ...rest
})

/** `id name`, with a size when it is not a square. */
const list = (text: string): ShapeKind[] =>
  text
    .trim()
    .split('\n')
    .map((row) => {
      const [, id, name, width, height] = /^\s*(\w+) (.+?)(?: (\d+)x(\d+))?$/.exec(row)!
      return {
        id,
        name,
        preset: id,
        ...(width && { size: [Number(width), Number(height)] as [number, number] })
      }
    })

export const SHAPE_GROUPS: ShapeGroup[] = [
  {
    id: 'lines',
    name: 'Lines',
    shapes: [
      line('line', 'Line', 'line'),
      line('arrow', 'Arrow', 'line', { end: 'arrow' }),
      line('doubleArrow', 'Double arrow', 'line', { start: 'arrow', end: 'arrow' }),
      line('elbow', 'Elbow connector', 'bentConnector3'),
      line('elbowArrow', 'Elbow arrow connector', 'bentConnector3', { end: 'arrow' }),
      line('elbowDoubleArrow', 'Elbow double-arrow connector', 'bentConnector3', {
        start: 'arrow',
        end: 'arrow'
      }),
      line('curvedConnector', 'Curved connector', 'curvedConnector3'),
      line('curvedArrow', 'Curved arrow connector', 'curvedConnector3', { end: 'arrow' }),
      line('curvedDoubleArrow', 'Curved double-arrow connector', 'curvedConnector3', {
        start: 'arrow',
        end: 'arrow'
      }),
      { id: 'curve', name: 'Curve', preset: 'rect', freehand: 'curve' },
      { id: 'freeform', name: 'Freeform', preset: 'rect', freehand: 'polygon' },
      { id: 'scribble', name: 'Scribble', preset: 'rect', freehand: 'scribble' }
    ]
  },
  {
    id: 'rectangles',
    name: 'Rectangles',
    shapes: list(`
      rect Rectangle 144x96
      roundRect Rounded rectangle 144x96
      snip1Rect Snip single corner rectangle 144x96
      snip2SameRect Snip same side corner rectangle 144x96
      snip2DiagRect Snip diagonal corner rectangle 144x96
      snipRoundRect Snip and round single corner rectangle 144x96
      round1Rect Round single corner rectangle 144x96
      round2SameRect Round same side corner rectangle 144x96
      round2DiagRect Round diagonal corner rectangle 144x96`)
  },
  {
    id: 'basic',
    name: 'Basic shapes',
    shapes: [
      { id: 'textBox', name: 'Text Box', preset: 'rect', isTextBox: true, size: [192, 96] },
      ...list(`
      ellipse Ellipse
      triangle Triangle
      rtTriangle Right triangle
      parallelogram Parallelogram 144x96
      trapezoid Trapezoid
      diamond Diamond
      pentagon Regular pentagon
      hexagon Hexagon 112x96
      heptagon Heptagon
      octagon Octagon
      decagon Decagon
      dodecagon Dodecagon
      pie Pie
      chord Chord
      teardrop Teardrop
      frame Frame
      halfFrame Half frame
      corner L-shape
      diagStripe Diagonal stripe
      plus Cross
      plaque Plaque
      can Cylinder 80x112
      cube Cube
      bevel Bevel
      donut Ring
      noSmoking "No" symbol
      blockArc Block arc
      foldedCorner Folded corner
      smileyFace Smiley face
      heart Heart
      lightningBolt Lightning bolt
      sun Sun
      moon Moon 56x112
      cloud Cloud 144x96
      arc Arc
      bracketPair Double bracket 128x96
      bracePair Double brace 128x96
      leftBracket Left bracket 16x96
      rightBracket Right bracket 16x96
      leftBrace Left brace 24x96
      rightBrace Right brace 24x96`)
    ]
  },
  {
    id: 'arrows',
    name: 'Block arrows',
    shapes: list(`
      rightArrow Right arrow 128x64
      leftArrow Left arrow 128x64
      upArrow Up arrow 64x128
      downArrow Down arrow 64x128
      leftRightArrow Left-right arrow 144x64
      upDownArrow Up-down arrow 64x144
      quadArrow Quad arrow
      leftRightUpArrow Left-right-up arrow
      bentArrow Bent arrow
      uturnArrow U-turn arrow
      leftUpArrow Left-up arrow
      bentUpArrow Bent-up arrow
      curvedRightArrow Curved right arrow 72x112
      curvedLeftArrow Curved left arrow 72x112
      curvedUpArrow Curved up arrow 112x72
      curvedDownArrow Curved down arrow 112x72
      stripedRightArrow Striped right arrow 128x64
      notchedRightArrow Notched right arrow 128x64
      homePlate Pentagon arrow 128x64
      chevron Chevron 112x80
      rightArrowCallout Right arrow callout 128x96
      downArrowCallout Down arrow callout 96x128
      leftArrowCallout Left arrow callout 128x96
      upArrowCallout Up arrow callout 96x128
      leftRightArrowCallout Left-right arrow callout 160x96
      quadArrowCallout Quad arrow callout
      circularArrow Circular arrow`)
  },
  {
    id: 'equation',
    name: 'Equation shapes',
    shapes: list(`
      mathPlus Plus
      mathMinus Minus
      mathMultiply Multiply
      mathDivide Divide
      mathEqual Equal
      mathNotEqual Not equal`)
  },
  {
    id: 'flowchart',
    name: 'Flowchart',
    shapes: list(`
      flowChartProcess Process 128x80
      flowChartAlternateProcess Alternate process 128x80
      flowChartDecision Decision 128x80
      flowChartInputOutput Data 128x80
      flowChartPredefinedProcess Predefined process 128x80
      flowChartInternalStorage Internal storage
      flowChartDocument Document shape 128x80
      flowChartMultidocument Multidocument 128x80
      flowChartTerminator Terminator 128x48
      flowChartPreparation Preparation 128x80
      flowChartManualInput Manual input 128x80
      flowChartManualOperation Manual operation 128x80
      flowChartConnector Connector
      flowChartOffpageConnector Off-page connector
      flowChartPunchedCard Card 128x80
      flowChartPunchedTape Punched tape 128x80
      flowChartSummingJunction Summing junction
      flowChartOr Or
      flowChartCollate Collate 64x96
      flowChartSort Sort 64x96
      flowChartExtract Extract
      flowChartMerge Merge
      flowChartOnlineStorage Stored data 128x80
      flowChartDelay Delay
      flowChartMagneticTape Sequential access storage
      flowChartMagneticDisk Magnetic disk 96x80
      flowChartMagneticDrum Direct access storage 128x80
      flowChartDisplay Display 128x80`)
  },
  {
    id: 'stars',
    name: 'Stars and banners',
    shapes: list(`
      irregularSeal1 Explosion 1
      irregularSeal2 Explosion 2
      star4 4-point star
      star5 5-point star
      star6 6-point star
      star7 7-point star
      star8 8-point star
      star10 10-point star
      star12 12-point star
      star16 16-point star
      star24 24-point star
      star32 32-point star
      ribbon2 Up ribbon 176x64
      ribbon Down ribbon 176x64
      ellipseRibbon2 Curved up ribbon 176x72
      ellipseRibbon Curved down ribbon 176x72
      verticalScroll Vertical scroll 96x112
      horizontalScroll Horizontal scroll 128x96
      wave Wave 128x80
      doubleWave Double wave 144x80`)
  },
  {
    id: 'callouts',
    name: 'Callouts',
    shapes: list(`
      wedgeRectCallout Rectangular callout 128x80
      wedgeRoundRectCallout Rounded rectangular callout 128x80
      wedgeEllipseCallout Oval callout 128x80
      cloudCallout Cloud callout 128x80
      borderCallout1 Line callout 1 112x72
      borderCallout2 Line callout 2 112x72
      borderCallout3 Line callout 3 112x72
      accentCallout1 Line callout 1 (accent bar) 112x72
      accentCallout2 Line callout 2 (accent bar) 112x72
      accentCallout3 Line callout 3 (accent bar) 112x72
      callout1 Line callout 1 (no border) 112x72
      callout2 Line callout 2 (no border) 112x72
      callout3 Line callout 3 (no border) 112x72
      accentBorderCallout1 Line callout 1 (border and accent bar) 112x72
      accentBorderCallout2 Line callout 2 (border and accent bar) 112x72
      accentBorderCallout3 Line callout 3 (border and accent bar) 112x72`)
  }
]

const KINDS = new Map(SHAPE_GROUPS.flatMap(({ shapes }) => shapes).map((kind) => [kind.id, kind]))
export const kindOf = (id: string): ShapeKind | undefined => KINDS.get(id)

const BY_PRESET = new Map([...KINDS.values()].reverse().map((kind) => [kind.preset, kind] as const))
/** What a shape is called, from how it is drawn. */
export const presetName = (preset: string): string => BY_PRESET.get(preset)?.name ?? 'Shape'

const OPEN = new Set([
  'line',
  'arc',
  'bracketPair',
  'bracePair',
  'leftBracket',
  'rightBracket',
  'leftBrace',
  'rightBrace'
])
/** Only its line counts: an inside of its own color would be a surprise. */
export const isOpenPreset = (preset: string): boolean =>
  OPEN.has(preset) || /Connector\d$/.test(preset)
/** Drawn from one end to the other. */
export const isLinePreset = (preset: string): boolean =>
  preset === 'line' || /^(straight|bent|curved)Connector\d$/.test(preset)
