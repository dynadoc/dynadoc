export const extensionName = 'excelTable'

/** What is saved on a table (`sheet`, its name) and on its cells. */
export const extensionAttributeNames = {
  sheet: 'data-excel-table-sheet',
  /** `=SUM(A1:A3)` */
  raw: 'data-excel-table-raw',
  /** What the formula wrote last. */
  computed: 'data-excel-table-computed',
  format: 'data-excel-table-format',
  /** The id of the variable that has the value of the cell. */
  var: 'data-excel-table-var'
}
