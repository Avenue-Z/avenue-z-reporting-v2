/**
 * Works out the model workbook's own formulas, so the app can be checked against the sheet with its blank cells filled
 * (issue 711) without anyone editing the sheet. Used by tests and scripts/aeo-model-sheet-parity.mts only, never by the app.
 *
 * It covers the formulas the workbook uses and nothing more. Anything else throws, so a wrong answer is never guessed.
 * Pure: no network, and an error message names a cell, never a value.
 */
export type CellValue = string | number | boolean | null
/** `Tab!A1` to a typed value, or a formula starting with "=". A cell left out is blank. */
export type WorkbookCells = Record<string, CellValue>

/** A Google Sheets error value. It is a result that spreads through formulas, and IFERROR catches it. */
export class SheetError extends Error {
  constructor(readonly code: '#VALUE!' | '#DIV/0!' | '#N/A') {
    super(code)
    this.name = 'SheetError'
  }
}

const letters = (n: number): string => (n > 0 ? letters(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26)) : '')
const number = (column: string) => [...column].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)

/** structure.ts's normalizeFormula the other way round: the formula as it reads in the cell at `row` and `column`. */
export function denormalizeFormula(formula: string, row: number, column: string): string {
  return formula.replace(/(?:R\[(-?\d+)\]|\$(\d+))(?:C\[(-?\d+)\]|\$([A-Z]+))/g, (_, r, absRow, c, absColumn) =>
    (absColumn ? `$${absColumn}` : letters(number(column) + Number(c))) + (absRow ? `$${absRow}` : String(row + Number(r))))
}

type Range = { tab: string; from: [number, number]; to: [number, number] }
type Node =
  | { kind: 'value'; value: CellValue }
  | { kind: 'range'; range: Range }
  | { kind: 'call'; name: string; args: Node[] }
  | { kind: 'op'; op: string; left: Node; right: Node }
  | { kind: 'minus'; of: Node }

const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|"((?:[^"]|"")*)"|((?:'[^']+'|[A-Za-z]+)!)?\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?(?![\w(])|([A-Z]+)\(|(<>|[-+*/^=(),]))/y

const unsupported = (cell: string) => new Error(`${cell}: formula not supported`)

/** Google's order: comparison, then + and -, then * and /, then ^, with a leading minus tightest of all. */
const LEVELS = [['=', '<>'], ['+', '-'], ['*', '/'], ['^']]

function parse(formula: string, tab: string, cell: string): Node {
  const tokens: RegExpExecArray[] = []
  TOKEN.lastIndex = 1
  while (formula.slice(TOKEN.lastIndex).trim() !== '') {
    const token = TOKEN.exec(formula)
    if (!token) throw unsupported(cell)
    tokens.push(token)
  }
  let i = 0
  const symbol = () => tokens[i]?.[9]
  const take = (wanted: string) => {
    if (symbol() !== wanted) throw unsupported(cell)
    i++
  }
  const level = (n: number): Node => {
    if (n === LEVELS.length) return unary()
    let left = level(n + 1)
    for (let op = symbol(); op !== undefined && LEVELS[n].includes(op); op = symbol()) {
      i++
      left = { kind: 'op', op, left, right: level(n + 1) }
    }
    return left
  }
  const unary = (): Node => {
    if (symbol() === '-') { i++; return { kind: 'minus', of: unary() } }
    const token = tokens[i++]
    if (!token) throw unsupported(cell)
    const [, digits, text, sheet, column, row, toColumn, toRow, name, other] = token
    if (digits !== undefined) return { kind: 'value', value: Number(digits) }
    if (text !== undefined) return { kind: 'value', value: text.replace(/""/g, '"') }
    if (column !== undefined) {
      return { kind: 'range', range: {
        tab: sheet ? sheet.slice(0, -1).replace(/^'|'$/g, '') : tab,
        from: [number(column), Number(row)], to: [number(toColumn ?? column), Number(toRow ?? row)],
      } }
    }
    if (name !== undefined) {
      const args: Node[] = []
      while (symbol() !== ')') {
        if (args.length > 0) take(',')
        args.push(level(0))
      }
      i++
      return { kind: 'call', name, args }
    }
    if (other !== '(') throw unsupported(cell)
    const inner = level(0)
    take(')')
    return inner
  }
  const tree = level(0)
  if (i !== tokens.length) throw unsupported(cell)
  return tree
}

const isBlank = (v: CellValue) => v === null || v === ''
function toNumber(v: CellValue): number {
  if (v === null) return 0
  if (typeof v === 'number') return v
  throw new SheetError('#VALUE!')
}
/** Text matches whatever its case, as in Google Sheets. A blank cell equals "". */
const same = (a: CellValue, b: CellValue) => (isBlank(a) && isBlank(b))
  || (typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : a === b)

/** A reader for any cell. Each formula is worked out once. */
export function calculate(cells: WorkbookCells): (address: string) => CellValue | SheetError {
  const done = new Map<string, CellValue | SheetError>()
  const open = new Set<string>()

  function read(address: string): CellValue {
    let result = done.get(address)
    if (result === undefined) {
      const raw = cells[address] ?? null
      if (typeof raw === 'string' && raw.startsWith('=')) {
        if (open.has(address)) throw new Error(`${address}: circular formula`)
        open.add(address)
        try {
          result = evaluate(parse(raw, address.slice(0, address.lastIndexOf('!')), address), address)
        } catch (error) {
          if (!(error instanceof SheetError)) throw error
          result = error
        }
        open.delete(address)
      } else result = raw
      done.set(address, result)
    }
    if (result instanceof SheetError) throw result
    return result
  }

  function evaluate(node: Node, cell: string): CellValue {
    const value = (n: Node) => evaluate(n, cell)
    /** The range's rows, read lazily so an error is only met where a function reads the cell. */
    const grid = (n: Node | undefined): (() => CellValue)[][] => {
      if (n?.kind !== 'range') throw unsupported(cell)
      const { tab, from, to } = n.range
      return Array.from({ length: to[1] - from[1] + 1 }, (_, r) =>
        Array.from({ length: to[0] - from[0] + 1 }, (_, c) => () => read(`${tab}!${letters(from[0] + c)}${from[1] + r}`)))
    }
    const list = (n: Node | undefined) => grid(n).flat()
    /** Numbers only: a range's text, blanks and true or false are left out, as SUM and AVERAGE do. */
    const numbers = (nodes: Node[]) => nodes.flatMap((n) => {
      const multi = n.kind === 'range'
      const values = multi ? list(n).map((get) => get()) : [value(n)]
      return multi ? values.filter((v) => typeof v === 'number') : values.map(toNumber)
    })
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
    const mean = (values: number[]) => {
      if (values.length === 0) throw new SheetError('#DIV/0!')
      return sum(values) / values.length
    }
    /** Positions whose cell equals the criterion, or is above N for ">N". Any other pattern or comparison is not supported. */
    const matches = (range: Node | undefined, criterion: Node | undefined) => {
      if (!criterion) throw unsupported(cell)
      const wanted = value(criterion)
      const above = typeof wanted === 'string' ? /^>(\d+(?:\.\d+)?)$/.exec(wanted)?.[1] : undefined
      if (above !== undefined) return list(range).flatMap((get, i) => { const v = get(); return typeof v === 'number' && v > Number(above) ? [i] : [] })
      if (typeof wanted === 'string' && /^[<>=]|[*?~]/.test(wanted)) throw unsupported(cell)
      return list(range).flatMap((get, i) => (same(get(), wanted) ? [i] : []))
    }
    const matched = (range: Node | undefined, criterion: Node | undefined, from: Node | undefined) => {
      const source = list(from)
      return matches(range, criterion).map((i) => source[i]()).filter((v) => typeof v === 'number')
    }

    switch (node.kind) {
      case 'value': return node.value
      case 'minus': return -toNumber(value(node.of))
      case 'range': {
        const cellsIn = list(node)
        if (cellsIn.length !== 1) throw unsupported(cell)
        return cellsIn[0]()
      }
      case 'op': {
        const [a, b] = [value(node.left), value(node.right)]
        if (node.op === '=') return same(a, b)
        if (node.op === '<>') return !same(a, b)
        const [x, y] = [toNumber(a), toNumber(b)]
        if (node.op === '/' && y === 0) throw new SheetError('#DIV/0!')
        return node.op === '+' ? x + y : node.op === '-' ? x - y : node.op === '*' ? x * y : node.op === '/' ? x / y : x ** y
      }
      case 'call': {
        const { args } = node
        switch (node.name) {
          case 'FALSE': return false
          case 'IF': {
            if (args.length !== 3) throw unsupported(cell)
            return value(value(args[0]) ? args[1] : args[2])
          }
          case 'IFERROR': {
            if (args.length !== 2) throw unsupported(cell)
            try { return value(args[0]) } catch (error) {
              if (error instanceof SheetError) return value(args[1])
              throw error
            }
          }
          case 'ISNUMBER': {
            if (args.length !== 1) throw unsupported(cell)
            try { return typeof value(args[0]) === 'number' } catch (error) {
              if (error instanceof SheetError) return false
              throw error
            }
          }
          case 'SUM': return sum(numbers(args))
          case 'MIN': return Math.min(...numbers(args))
          case 'MAX': return Math.max(...numbers(args))
          case 'AVERAGE': return mean(numbers(args))
          case 'COUNTA': return args.flatMap(list).filter((get) => get() !== null).length
          case 'COUNTIF': return matches(args[0], args[1]).length
          case 'SUMIF': return sum(matched(args[0], args[1], args[2]))
          case 'AVERAGEIF': return mean(matched(args[0], args[1], args[2]))
          case 'VLOOKUP': {
            if (args.length !== 4 || value(args[3]) !== false) throw unsupported(cell)
            const wanted = value(args[0])
            const column = toNumber(value(args[2])) - 1
            const row = grid(args[1]).find((r) => same(r[0](), wanted))
            if (!row) throw new SheetError('#N/A')
            return row[column]()
          }
          default: throw unsupported(cell)
        }
      }
    }
  }

  return (address) => {
    try { return read(address) } catch (error) {
      if (error instanceof SheetError) return error
      throw error
    }
  }
}
