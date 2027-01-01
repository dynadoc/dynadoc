/** The lists of the table tabs. The right-click menu and the bar above a selection show them too. */
import {
  deleteColumns,
  deleteRows,
  deleteWholeTable,
  insertColumns,
  insertRows,
  selectPart
} from '../../../../../extensions/tiptap/CustomTableExtension/tableCommands'
import type { TextDirection } from '../../../../../extensions/tiptap/CustomTableExtension/tableStyle'
import type { DropdownItem } from '../../../dropdown/types'
import { fluentUIcons } from '../../../icons/Icons'
import { BORDER_LIST, borderIcon } from './borderChoices'
import {
  drawBorders,
  drawDiagonal,
  evenColumns,
  evenRows,
  fastCalculate,
  fitTable,
  onTable,
  openTableDialog,
  setDirection,
  splitTableBy,
  turnTable
} from './tableActions'

const light = (name: string): string => `<i class="ph-light ph-${name}"></i>`
const item = (label: string, icon: string, run: () => void): DropdownItem => ({
  __label: label,
  __icon: icon,
  __onClick: run
})
const LINE: DropdownItem = { __type: 'separator' }

export const insertItems = (): DropdownItem[] => [
  item('Rows Above', fluentUIcons.fluentUIconTableInsertRowBefore, () =>
    onTable(insertRows('before'))
  ),
  item('Rows Below', fluentUIcons.fluentUIconTableInsertRowAfter, () =>
    onTable(insertRows('after'))
  ),
  item('Columns Left', fluentUIcons.fluentUIconTableInsertColumnLeft, () =>
    onTable(insertColumns('before'))
  ),
  item('Columns Right', fluentUIcons.fluentUIconTableInsertColumnRight, () =>
    onTable(insertColumns('after'))
  ),
  LINE,
  item('Insert Cells...', light('selection-plus'), () => openTableDialog('insertCells'))
]

export const deleteItems = (): DropdownItem[] => [
  item('Delete Cells...', light('selection-slash'), () => openTableDialog('deleteCells')),
  item('Delete Columns', fluentUIcons.fluentUIconDeleteColumn, () => onTable(deleteColumns)),
  item('Delete Rows', fluentUIcons.fluentUIconDeleteRow, () => onTable(deleteRows)),
  item('Delete Table', fluentUIcons.fluentUIconTableDelete, () => onTable(deleteWholeTable))
]

export const splitTableItems = (): DropdownItem[] => [
  item('Split Table by Row', light('square-split-vertical'), () => splitTableBy('y')),
  item('Split Table by Column', light('square-split-horizontal'), () => splitTableBy('x'))
]

export const fitItems = (): DropdownItem[] => [
  item('AutoFit Table to Window', light('arrows-out-line-horizontal'), () => fitTable('window')),
  item('AutoFit Table to Contents', light('arrows-in-line-horizontal'), () => fitTable('contents')),
  item('Transpose Columns and Rows', light('swap'), turnTable),
  item('Distribute Rows', light('rows'), evenRows),
  item('Distribute Columns', light('columns'), evenColumns)
]

export const calculateItems = (): DropdownItem[] => [
  item('Sum', light('sigma'), () => fastCalculate('sum')),
  item('Average', light('math-operations'), () => fastCalculate('average')),
  item('Max', light('sort-descending'), () => fastCalculate('max')),
  item('Min', light('sort-ascending'), () => fastCalculate('min'))
]

export const selectItems = (): DropdownItem[] => [
  item('Select Cell', light('selection'), () => onTable(selectPart('cell'))),
  item('Select Column', light('columns'), () => onTable(selectPart('column'))),
  item('Select Row', light('rows'), () => onTable(selectPart('row'))),
  item('Select Table', light('selection-all'), () => onTable(selectPart('table')))
]

const DIRECTIONS: [TextDirection | null, string, string][] = [
  [null, 'Horizontal', ''],
  ['vertical-rl', 'Vertical from Right to Left', 'writing-mode:vertical-rl'],
  ['vertical-lr', 'Vertical from Left to Right', 'writing-mode:vertical-lr'],
  ['rotate-90', 'Rotate All Text 90°', 'writing-mode:sideways-rl'],
  ['rotate-270', 'Rotate All Text 270°', 'writing-mode:sideways-lr']
]
export const directionItems = (): DropdownItem[] =>
  DIRECTIONS.map(([value, label, style]) =>
    item(label, `<span style="font-size:9px;line-height:1;${style}">Abc</span>`, () =>
      setDirection(value)
    )
  )

export const borderItems = (): DropdownItem[] => [
  ...BORDER_LIST.map(([where, label]) => item(label, borderIcon(where), () => drawBorders(where))),
  LINE,
  item('Diagonal Down Border', borderIcon('down'), () => drawDiagonal('down')),
  item('Diagonal Up Border', borderIcon('up'), () => drawDiagonal('up')),
  item('No Diagonal', borderIcon('none'), () => drawDiagonal(null)),
  LINE,
  item('Borders and Shading...', light('sliders-horizontal'), () => openTableDialog('borders'))
]
