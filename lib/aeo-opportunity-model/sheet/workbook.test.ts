import { describe, expect, it } from 'vitest'
import { calculate, denormalizeFormula, SheetError, type WorkbookCells } from './workbook'
import { normalizeFormula } from './structure'

const run = (cells: WorkbookCells) => calculate(cells)
const one = (formula: string, cells: WorkbookCells = {}) => run({ ...cells, 'S!Z1': formula })('S!Z1')

describe('calculate: the workbook formulas, worked out the way Google Sheets does', () => {
  it.each([
    ['=1+2*3', 7], ['=(1+2)*3', 9], ['=2*1.5^2', 4.5], ['=-2^2', 4], ['=10/4-1', 1.5], ['=2^3^2', 64],
    ['=1<>2', true], ['="a"="A"', true], ['="x"<>"y"', true], ['=FALSE()', false],
    ['=IF(1=2,"no","yes")', 'yes'], ['="it""s"', 'it"s'], ['=MIN(1,0.4)+MAX(0,-1)', 0.4],
  ])('%s is %j', (formula, expected) => expect(one(formula)).toBe(expected))

  it('reads cells, ranges and other tabs, with or without $', () => {
    const cells = { 'S!A1': 1, 'S!A2': 2, 'Model Data!B5': 10, 'S!C1': '=A1+$A$2', 'S!D1': "=C1*'Model Data'!$B$5" }
    expect(run(cells)('S!D1')).toBe(30)
    expect(one("=SUM(A1:A2)+SUM('Model Data'!B5:B9)", cells)).toBe(13)
  })

  it('a blank is 0 in a sum, equal to "", and left out of an average, also through a reference', () => {
    const cells = { 'S!A1': 4, 'S!A3': 2, 'S!B1': '=A1', 'S!B2': '=A2', 'S!B3': '=A3', 'S!B4': 'text' }
    expect(one('=A2+1', cells)).toBe(1)
    expect(one('=A2=""', cells)).toBe(true)
    expect(one('=AVERAGE(B1:B4)', cells)).toBe(3)
    expect(one('=ISNUMBER(A2)', cells)).toBe(false)
  })

  it('counts and sums by a matching cell, whatever its case', () => {
    const cells = { 'S!A1': 'Term', 'S!A2': 'term', 'S!A3': 'other', 'S!B1': 1, 'S!B2': 2, 'S!B3': 4 }
    expect(one('=COUNTIF(A1:A3,"TERM")', cells)).toBe(2)
    expect(one('=SUMIF(A1:A3,"term",B1:B3)', cells)).toBe(3)
    expect(one('=SUMIF(A1:A3,"none",B1:B3)', cells)).toBe(0)
    expect(one('=COUNTIF(B1:B3,">1")', cells)).toBe(2)
    expect(one('=AVERAGEIF(A1:A3,"term",B1:B3)', cells)).toBe(1.5)
    expect(one('=VLOOKUP("other",A1:B3,2,FALSE())', cells)).toBe(4)
  })

  it('errors spread, and IFERROR catches them', () => {
    const cells = { 'S!A1': 'words' }
    expect(one('=A1*2', cells)).toEqual(new SheetError('#VALUE!'))
    expect(one('=1/0')).toEqual(new SheetError('#DIV/0!'))
    expect(one('=AVERAGE(A1:A2)', cells)).toEqual(new SheetError('#DIV/0!'))
    expect(one('=SUM(B1:B2)', { 'S!B1': '=1/0' })).toEqual(new SheetError('#DIV/0!'))
    expect(one('=IFERROR(VLOOKUP("x",A1:B2,2,FALSE()),"none")', cells)).toBe('none')
    // Only the branch taken is worked out.
    expect(one('=IF(1=1,5,1/0)')).toBe(5)
  })

  // It never guesses: anything it was not built for stops the run.
  it.each(['=NOW()', '=SUM(A1:A2', '=A1 & A2', '=COUNTIF(A1:A2,"<>x")', '=COUNTIF(A1:A2,"a*")', '=VLOOKUP("x",A1:B2,2,1=1)', '={1,2}', '=1+'])(
    'refuses %s', (formula) => expect(() => one(formula)).toThrow(/not supported/))

  it('refuses a formula that reads itself', () => {
    expect(() => run({ 'S!A1': '=B1', 'S!B1': '=A1' })('S!A1')).toThrow(/circular/)
  })
})

it('denormalizeFormula turns a pinned formula back into the one in the cell', () => {
  for (const [formula, row, column] of [
    ["=IF(H7=\"\",\"\",SUMIF('Profound Demand'!$A$5:$A$204,H7,'Profound Demand'!$B$5:$B$204))", 7, 'I'],
    ["=SUM('Model Data'!$Q$5:$Q$104)*(1+Inputs!$B$16)^($B9/Inputs!$B$9)", 9, 'C'],
    ['=SUM(AB5:AB16)+B$4', 17, 'AB'],
  ] as const) expect(denormalizeFormula(normalizeFormula(formula, row, column), row, column)).toBe(formula)
})
