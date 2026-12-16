import { describe, expect, it } from 'vitest'
import { correctBlanks, differsFromSheet, gridCells, parityValuesOf } from './corrected'
import type { SheetGrid } from './structure'

const text = (stringValue: string) => ({ userEnteredValue: { stringValue } })
const num = (numberValue: number) => ({ userEnteredValue: { numberValue } })
const formula = (formulaValue: string) => ({ userEnteredValue: { formulaValue } })

const grid: SheetGrid = { sheets: [
  { properties: { title: 'Inputs' }, data: [{ startRow: 14, rowData: [
    { values: [text('Visibility lift to target (percentage points)'), num(0.1), num(0.2), num(0.3)] },
    { values: [text('Annual AI demand growth'), num(0.475)] },
    { values: [text('Ahrefs-to-AI demand factor'), num(0.2), {}, num(0.5)] },
    { values: [text('AI recommendation visit rate'), num(0.064)] },
    { values: [text('AI referral traffic conversion rate'), num(0.114)] },
    { values: [text('Revenue per converted customer ($)'), text('Fill this in'), text('Fill this in')] },
    { values: [text('Equivalent search value per visit ($)'), num(7)] },
  ] }] },
  { properties: { title: 'Monthly Model' }, data: [{ startRow: 16, startColumn: 2, rowData: [{ values: [formula("=Inputs!C16*2"), formula('=Inputs!B20*2')] }] }] },
] }

describe('gridCells', () => {
  it('names every typed cell and formula by its tab and address, with the grid\'s own offsets', () => {
    const cells = gridCells(grid)
    expect(cells['Inputs!B16']).toBe(0.475)
    expect(cells['Inputs!C17']).toBeUndefined()
    expect(cells['Monthly Model!C17']).toBe('=Inputs!C16*2')
    expect(cells['Monthly Model!D17']).toBe('=Inputs!B20*2')
  })
})

describe('correctBlanks', () => {
  const { cells, filled } = correctBlanks(gridCells(grid), { lifetimeRevenue: 1000, costPerClick: 4 })
  it('gives Base and High the Low rate, and never replaces a number that is already there', () => {
    expect([cells['Inputs!C16'], cells['Inputs!D16'], cells['Inputs!C17'], cells['Inputs!D17']]).toEqual([0.475, 0.475, 0.2, 0.5])
    expect(cells['Inputs!C15']).toBe(0.2)
  })
  it('fills LTV and CPC for all three scenarios where the sheet has no number, and keeps the sheet\'s own', () => {
    expect(['B', 'C', 'D'].map((c) => cells[`Inputs!${c}20`])).toEqual([1000, 1000, 1000])
    expect(['B', 'C', 'D'].map((c) => cells[`Inputs!${c}21`])).toEqual([7, 7, 7])
  })
  it('lists what it filled, cell names only', () => {
    expect(filled).toEqual(['C16', 'D16', 'C17', 'C18', 'D18', 'C19', 'D19', 'B20', 'C20', 'D20', 'C21', 'D21'].map((a) => `Inputs!${a}`))
  })
  it('works on a copy: the cells it was given do not change', () => {
    const given = gridCells(grid)
    correctBlanks(given, { lifetimeRevenue: 1, costPerClick: 1 })
    expect(given['Inputs!C16']).toBeUndefined()
  })
})

describe('differsFromSheet', () => {
  const cells = gridCells(grid)
  it('passes when every formula gives Google\'s own answer, errors included', () => {
    expect(differsFromSheet(cells, { 'Monthly Model!C17': 0, 'Monthly Model!D17': '#VALUE!' })).toEqual({ checked: 2, differs: [] })
  })
  it('reads the code of a Google error, which can carry an explanation after it', () => {
    const live = (error: string) => differsFromSheet(cells, { 'Monthly Model!C17': 0, 'Monthly Model!D17': error }).differs
    expect(live("#VALUE! (Function MULTIPLY parameter 2 expects number values.)")).toEqual([])
    expect(live('#DIV/0! (Function DIVIDE parameter 2 cannot be zero.)')).toEqual(['Monthly Model!D17'])
  })
  it('names a formula the calculator does not support, and goes on', () => {
    expect(differsFromSheet({ 'S!A1': '=NOW()', 'S!A2': '=1+1' }, { 'S!A1': 1, 'S!A2': 2 })).toEqual({ checked: 2, differs: ['S!A1'] })
  })
  it('names each formula that does not, and one Google gave no answer for', () => {
    expect(differsFromSheet(cells, { 'Monthly Model!C17': 0.1 })).toEqual({ checked: 2, differs: ['Monthly Model!C17', 'Monthly Model!D17'] })
  })
})

it('parityValuesOf lays the calculated cells out as the sheet read does, with errors as their text', () => {
  const values = parityValuesOf(gridCells(grid))
  expect(values.demand12).toEqual([[0]])
  expect(values.monthly[0][0]).toBe('#VALUE!')
  expect(values.monthly[0]).toHaveLength(20)
  expect(values.scenarioRates).toEqual([['', ''], ['', 0.5], ['', ''], ['', '']])
  expect(values.inputs[15].slice(0, 2)).toEqual(['Annual AI demand growth', 0.475])
})
