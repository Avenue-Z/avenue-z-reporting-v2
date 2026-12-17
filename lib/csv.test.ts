import { describe, expect, test } from 'vitest'
import { csvCell, toCsv } from './csv'

describe('csvCell', () => {
  test('a formula-looking cell gets a leading apostrophe', () => {
    for (const v of ['=SUM(A1)', '+1+1', '-cmd', '@x', '\tx', '\rx']) expect(csvCell(v).replace(/^"|"$/g, '')).toBe(`'${v}`)
  })
  test('a plain number stays raw, negative included', () => {
    for (const v of ['-12.5', '0', '3.25', '1e-7']) expect(csvCell(v)).toBe(v)
  })
  test('comma, quote, CR and LF quote the cell and double inner quotes', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('a\nb')).toBe('"a\nb"')
    expect(csvCell('a\rb')).toBe('"a\rb"')
  })
  test('a plain word is untouched and an empty cell stays empty', () => {
    expect(csvCell('Spring sale')).toBe('Spring sale')
    expect(csvCell('')).toBe('')
  })
})

describe('toCsv', () => {
  test('ends every line with CRLF and writes nulls as empty cells', () => {
    expect(toCsv(['a', 'b'], [['1', null as unknown as string], ['x,y', '-2']])).toBe('a,b\r\n1,\r\n"x,y",-2\r\n')
  })
})
