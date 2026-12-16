import { describe, expect, it } from 'vitest'
import fixture from './fixtures/inputs-2026-12-08.json'
import { MODEL_RATES } from '../model'
import { parseInputs } from './parse-inputs'
import { PIN_REFUSALS, pinJson, pinRefusal, scanPin } from './pin'
import { diffStructure, fingerprint, normalizeFormula, structureHash, type SheetGrid, type Structure } from './structure'

// Hand-built grids only. Never the live sheet.

type Rows = unknown[][]
type Tab = { title: string; rows: Rows; columns?: number }

const COLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const at = (letter: string) => COLS.indexOf(letter)

function cell(v: unknown) {
  if (v === undefined || v === '') return {}
  if (typeof v === 'string' && v.startsWith('=')) return { userEnteredValue: { formulaValue: v } }
  if (typeof v === 'string') return { userEnteredValue: { stringValue: v } }
  if (typeof v === 'number') return { userEnteredValue: { numberValue: v } }
  if (typeof v === 'boolean') return { userEnteredValue: { boolValue: v } }
  throw new Error('bad test cell')
}

function grid(tabs: Tab[], namedRanges: string[] = []): SheetGrid {
  return {
    namedRanges: namedRanges.map((name) => ({ name, range: { sheetId: 0 } })),
    sheets: tabs.map((t) => ({
      properties: { title: t.title, gridProperties: { columnCount: t.columns ?? 26 } },
      data: [{ rowData: t.rows.map((r) => ({ values: (r ?? []).map(cell) })) }],
    })),
  }
}

/** A row from column letters to values. */
function row(cells: Record<string, unknown>): unknown[] {
  const out: unknown[] = []
  for (const [k, v] of Object.entries(cells)) {
    const i = at(k)
    while (out.length < i) out.push('')
    out[i] = v
  }
  return out
}

const PROSPECT: Record<number, unknown> = {
  4: 'FAKE Project Zeta',
  5: 'FAKE Brand Zeta',
  6: 'fakezeta.example',
  8: 'FAKE High',
  10: 'FAKE 2026-11-30',
  20: 98765.4321,
  21: 12.3456789,
}
const PROSPECT_TEXT = ['FAKE', 'fakezeta', '98765.4321', '12.3456789']

function inputsRows(prospect = PROSPECT): Rows {
  const rows = JSON.parse(JSON.stringify(fixture)) as Rows
  for (const [r, v] of Object.entries(prospect)) {
    const x = rows[Number(r) - 1]
    while (x.length < 2) x.push('')
    x[1] = v
  }
  return rows
}

function modelDataRows(last = 104): Rows {
  const rows: Rows = [['Model Data'], [], [], row({ A: 'Prompt', B: 'Visibility', E: 'Score', H: 'Profound Head Term', Q: 'Demand', T: 'Notes' })]
  for (let r = 5; r <= last; r++) {
    rows.push(
      row({
        A: `='Peec Snapshot'!A${r}`,
        B: `='Peec Snapshot'!B${r}`,
        E: `=IF(A${r}="","",LOG10(B${r}+1))`,
        H: `head term ${r}`,
        Q: `=E${r}*Inputs!$B$17`,
        T: `note ${r}`,
      }),
    )
  }
  return rows
}

function monthlyRows(): Rows {
  const rows: Rows = [['Monthly Model'], [], [], row({ A: 'Month', B: 'Index', C: 'Demand', D: 'Visits' })]
  for (let r = 5; r <= 16; r++) {
    rows.push(
      row({
        A: r - 4,
        B: r - 4,
        C: `=SUM('Model Data'!$Q$5:$Q$104)*(1+Inputs!$B$16)^($B${r}/Inputs!$B$9)`,
        D: `=C${r}*Inputs!$B$18`,
      }),
    )
  }
  return rows
}

function evidenceRows(title: string, last = 20): Rows {
  const rows: Rows = [[title], [], [], row({ A: 'Prompt', B: 'Visibility' })]
  for (let r = 5; r <= last; r++) rows.push(row({ A: `prompt ${r}`, B: r / 100 }))
  return rows
}

function tabs(): Tab[] {
  return [
    { title: 'Summary', rows: [['Summary'], row({ B: "=SUM('Monthly Model'!D5:D16)" })] },
    { title: 'Inputs', rows: inputsRows() },
    { title: 'Model Data', rows: modelDataRows() },
    { title: 'Monthly Model', rows: monthlyRows() },
    { title: 'Topic View', rows: [['Topic View'], [], [], row({ A: 'Topic' }), row({ A: "='Model Data'!A5" })] },
    { title: 'Peec Snapshot', rows: evidenceRows('Peec Snapshot') },
    { title: 'Profound Demand', rows: evidenceRows('Profound Demand') },
    { title: 'Ahrefs Context', rows: evidenceRows('Ahrefs Context') },
  ]
}

function edit(ts: Tab[], title: string, r: number, letter: string, v: unknown): Tab[] {
  const t = ts.find((x) => x.title === title)
  if (!t) throw new Error(title)
  while (t.rows.length < r) t.rows.push([])
  const x = t.rows[r - 1]
  while (x.length <= at(letter)) x.push('')
  x[at(letter)] = v
  return ts
}

const fp = (ts: Tab[], named: string[] = []) => fingerprint(grid(ts, named))
const diff = (a: Tab[], b: Tab[]) => diffStructure(fp(a), fp(b))

describe('normalizeFormula', () => {
  it('gives the same entry for a formula dragged down a row', () => {
    expect(normalizeFormula("='Peec Snapshot'!A5", 5, 'A')).toBe(normalizeFormula("='Peec Snapshot'!A6", 6, 'A'))
  })

  it('keeps every $ part as written and never touches a bare number', () => {
    const n = normalizeFormula("=SUM('Model Data'!$Q$5:$Q$104)*(1+Inputs!$B$16)^($B16/Inputs!$B$9)", 16, 'C')
    expect(n).toContain('Inputs!$B$16')
    expect(n).toContain("'Model Data'!$Q$5:$Q$104")
    expect(n).toContain('Inputs!$B$9')
    expect(n).toContain('(1+')
    expect(n).toContain('R[0]$B')
    expect(normalizeFormula('=D15*2+16', 16, 'E')).toBe('=R[-1]C[-1]*2+16')
    expect(normalizeFormula('=B$16', 20, 'D')).toBe('=$16C[-2]')
  })

  it('never touches text inside double quotes', () => {
    expect(normalizeFormula('=IF(A5="B16","Low","")', 5, 'C')).toContain('"B16"')
    expect(normalizeFormula('=IF(A5="say ""B16"" now",1,0)', 5, 'C')).toContain('"say ""B16"" now"')
  })

  it('treats a token followed by ( as a function, not a reference', () => {
    expect(normalizeFormula('=LOG10(A5)', 5, 'B')).toBe(normalizeFormula('=LOG10(A6)', 6, 'B'))
    const n = normalizeFormula('=ATAN2(A5,B5)+DAYS360(C5,D5)', 5, 'E')
    expect(n).toContain('ATAN2(')
    expect(n).toContain('DAYS360(')
    expect(normalizeFormula('=DEC2BIN(A5)', 5, 'B')).toContain('DEC2BIN(')
  })

  it('never reads a column past XFD as a reference', () => {
    expect(normalizeFormula('=XFE5+A5', 5, 'B')).toBe('=XFE5+R[0]C[-1]')
    expect(normalizeFormula('=XFD5', 5, 'A')).not.toContain('XFD')
  })

  it('handles columns past Z and a sheet whose name looks like a cell', () => {
    expect(normalizeFormula('=AB7', 7, 'AA')).toBe('=R[0]C[1]')
    expect(normalizeFormula('=Q1!A5', 5, 'A')).toBe('=Q1!R[0]C[0]')
  })

  it("reads a quoted sheet name with a doubled apostrophe as one name", () => {
    expect(normalizeFormula("='It''s'!A5", 5, 'B')).toBe(normalizeFormula("='It''s'!A6", 6, 'B'))
    expect(normalizeFormula("='It''s'!A5", 5, 'B')).toBe("='It''s'!R[0]C[-1]")
  })

  it('leaves a formula with an unbalanced quote readable and stable', () => {
    expect(normalizeFormula('=IF(A5="B16', 5, 'C')).toBe('=IF(R[0]C[-2]="B16')
    expect(normalizeFormula("='Peec Snap!A5", 5, 'C')).toBe("='Peec Snap!A5")
  })
})

describe('fingerprint and structureHash', () => {
  it('groups formulas by column, one entry for a dragged column', () => {
    const s = fp(tabs())
    expect(s.formulas['Model Data!A']).toHaveLength(1)
    expect(s.formulas['Model Data!E']).toEqual([normalizeFormula('=IF(A5="","",LOG10(B5+1))', 5, 'E')])
    expect(s.tabs.map((t) => t.title)).toEqual(['Summary', 'Inputs', 'Model Data', 'Monthly Model', 'Topic View', 'Peec Snapshot', 'Profound Demand', 'Ahrefs Context'])
    expect(s.overwritten).toEqual([])
    expect(s.namedRanges).toEqual([])
  })

  it('watches calculation tab rows 1 to 4, Monthly Model A:B and evidence row 4 only', () => {
    const s = fp(tabs())
    expect(s.values['Model Data!B4']).toBe('Visibility')
    expect(s.values['Model Data!H5']).toBeUndefined()
    expect(s.values['Model Data!T5']).toBeUndefined()
    expect(s.values['Monthly Model!B7']).toBe(3)
    expect(s.values['Peec Snapshot!A4']).toBe('Prompt')
    expect(s.values['Peec Snapshot!A1']).toBeUndefined()
    expect(s.values['Peec Snapshot!A5']).toBeUndefined()
    expect(s.values['Summary!A1']).toBeUndefined()
    expect(s.values['Inputs!E16']).toBe(fixture[15][4])
  })

  it('hashes the same structure to the same hex, whatever the key order', () => {
    const s = fp(tabs())
    const shuffled: Structure = { ...s, values: Object.fromEntries(Object.entries(s.values).reverse()) }
    expect(structureHash(s)).toMatch(/^[0-9a-f]{64}$/)
    expect(structureHash(shuffled)).toBe(structureHash(s))
    expect(structureHash(fp(edit(tabs(), 'Inputs', 16, 'C', 0.5)))).not.toBe(structureHash(s))
  })

  it('copes with missing arrays, offsets and odd cell shapes', () => {
    expect(() => fingerprint({})).not.toThrow()
    expect(fingerprint({}).tabs).toEqual([])
    const odd = {
      sheets: [
        { properties: { title: 'Summary' } },
        { properties: { title: 'Model Data', gridProperties: {} }, data: [{}] },
        {
          properties: { title: 'Topic View', gridProperties: { columnCount: 30 } },
          data: [
            {
              startRow: 6,
              startColumn: 27,
              rowData: [{}, { values: [{}, { userEnteredValue: { formulaValue: '=AA7' } }] }, { values: [{ userEnteredValue: { numberValue: 'x' } }, { userEnteredValue: null }, { userEnteredValue: { errorValue: { type: 'ERROR' } } }] }],
            },
          ],
        },
      ],
    } as unknown as SheetGrid
    const s = fingerprint(odd)
    expect(s.tabs).toEqual([
      { title: 'Summary', columns: 0 },
      { title: 'Model Data', columns: 0 },
      { title: 'Topic View', columns: 30 },
    ])
    // Row 8 (startRow 6 + 1, 1-based 8), column AC (startColumn 27 + 1).
    expect(s.formulas['Topic View!AC']).toEqual([normalizeFormula('=AA7', 8, 'AC')])
    expect(s.formulas['Topic View!AC'][0]).toBe('=R[-1]C[-2]')
  })

  it('stays linear on a full 1000 by 26 grid across 8 tabs', () => {
    const big: Tab[] = tabs().map((t) => {
      const rows = [...t.rows]
      while (rows.length < 1000) rows.push(row({ A: `=B${rows.length + 1}`, Z: rows.length }))
      return { ...t, rows }
    })
    const started = Date.now()
    const s = fp(big)
    expect(Date.now() - started).toBeLessThan(5000)
    expect(s.formulas['Peec Snapshot!A']).toBeDefined()
  })
})

describe('Inputs exclusions follow the labels', () => {
  it('holds no fake prospect value', () => {
    const text = JSON.stringify(fp(tabs()))
    for (const p of PROSPECT_TEXT) expect(text).not.toContain(p)
    expect(text).toContain('Inputs!A4')
    expect(text).toContain('Inputs!E16')
  })

  it('after a row is inserted above row 4: a change, still no prospect value, prospect edits never alert', () => {
    const moved = tabs()
    moved[1].rows.splice(3, 0, [])
    const d = diff(tabs(), moved)
    expect(d.total).toBeGreaterThan(0)
    expect(d.problems).toHaveLength(1)
    expect(d.problems[0].kind).toBe('structure')

    const movedText = JSON.stringify(fp(moved))
    for (const p of PROSPECT_TEXT) expect(movedText).not.toContain(p)

    const other: Record<number, unknown> = {
      4: 'Another Project',
      5: 'Another Brand',
      6: 'another.example',
      8: 'Low',
      10: 'Dec 1',
      20: 55555.111,
      21: 4.25,
    }
    const moved2 = tabs()
    moved2[1].rows = inputsRows(other)
    moved2[1].rows.splice(3, 0, [])
    expect(diff(moved, moved2)).toEqual({ places: [], total: 0, problems: [] })

    const parsed = parseInputs(moved[1].rows)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(parsed.config.rates).toEqual(MODEL_RATES)
  })

  it('leaves an excluded Inputs cell out when it holds a formula', () => {
    const withFormulas = () => edit(edit(tabs(), 'Inputs', 5, 'B', '="FAKE Acme"'), 'Inputs', 20, 'B', '=1200*3')
    const s = fp(withFormulas())
    const text = JSON.stringify(s)
    expect(text).not.toContain('FAKE')
    expect(text).not.toContain('1200')
    expect(s.formulas['Inputs!B']).toBeUndefined()
    const changed = edit(edit(withFormulas(), 'Inputs', 5, 'B', '="FAKE Other Co"'), 'Inputs', 20, 'B', '=999*2')
    expect(diffStructure(s, fp(changed))).toEqual({ places: [], total: 0, problems: [] })
    expect(diff(tabs(), withFormulas()).total).toBe(0)
  })

  it('still fingerprints a formula in a watched Inputs cell', () => {
    const s = fp(edit(tabs(), 'Inputs', 16, 'C', '=B16*2'))
    expect(s.formulas['Inputs!C']).toEqual(['=R[0]C[-1]*2'])
    expect(diff(tabs(), edit(tabs(), 'Inputs', 16, 'C', '=B16*2')).places).toEqual(['Inputs!C (formula)'])
  })

  it('reports a renamed label at its column A address', () => {
    const d = diff(tabs(), edit(tabs(), 'Inputs', 16, 'A', 'Annual AI demand growth rate'))
    expect(d.places).toContain('Inputs!A16 (value)')
  })

  it('watches C:D and the E note on a rate row, and Base and High typed in', () => {
    expect(diff(tabs(), edit(tabs(), 'Inputs', 16, 'C', 0.5)).places).toEqual(['Inputs!C16 (value)'])
    expect(diff(tabs(), edit(tabs(), 'Inputs', 17, 'E', 'Another source')).places).toEqual(['Inputs!E17 (value)'])
    expect(diff(tabs(), edit(tabs(), 'Inputs', 16, 'B', 0.5)).total).toBe(0)
    expect(diff(tabs(), edit(tabs(), 'Inputs', 15, 'E', 'New guidance')).total).toBe(0)
    expect(diff(tabs(), edit(tabs(), 'Inputs', 20, 'E', 'New guidance')).total).toBe(0)
    expect(diff(tabs(), edit(tabs(), 'Inputs', 4, 'F', 'stray prospect note')).total).toBe(0)
  })
})

describe('a formula typed over', () => {
  it('records the address only and names it', () => {
    const over = edit(tabs(), 'Model Data', 12, 'E', 424242.5)
    const s = fp(over)
    expect(s.overwritten).toEqual(['Model Data!E12'])
    expect(JSON.stringify(s)).not.toContain('424242')
    const d = diffStructure(fp(tabs()), s)
    expect(d.places).toEqual(['Model Data!E12 (typed over a formula)'])
    expect(d.problems[0].message).not.toContain('424242')
    expect(d.problems[0].detail ?? '').not.toContain('424242')
  })

  it('ignores text in columns that hold no formula', () => {
    expect(diff(tabs(), edit(edit(tabs(), 'Model Data', 12, 'T', 'new note'), 'Model Data', 12, 'H', 'new head')).total).toBe(0)
    expect(diff(tabs(), edit(tabs(), 'Model Data', 7, 'T', 'typed')).total).toBe(0)
  })
})

describe('diffStructure on small grids', () => {
  it('finds nothing between identical grids', () => {
    expect(diff(tabs(), tabs())).toEqual({ places: [], total: 0, problems: [] })
  })

  it('names a changed formula by column', () => {
    expect(diff(tabs(), edit(tabs(), 'Model Data', 9, 'E', '=IF(A9="","",LOG10(B9+2))')).places).toEqual(['Model Data!E (formula)'])
  })

  it('names tabs added, removed, renamed and reordered', () => {
    expect(diff(tabs(), [...tabs(), { title: 'Notes', rows: [] }]).places).toEqual(["Tab 'Notes' added"])
    expect(diff(tabs(), tabs().filter((t) => t.title !== 'Summary')).places[0]).toBe("Tab 'Summary' removed")
    const renamed = tabs()
    renamed[0].title = 'Overview'
    expect(diff(tabs(), renamed).places).toEqual(["Tab 'Summary' renamed to 'Overview'"])
    const swapped = tabs()
    ;[swapped[6], swapped[7]] = [swapped[7], swapped[6]]
    expect(diff(tabs(), swapped).places).toEqual(['Tab order changed'])
  })

  it('names a changed header, a new named range and a wider tab', () => {
    expect(diff(tabs(), edit(tabs(), 'Model Data', 4, 'B', 'Visibility %')).places).toEqual(['Model Data!B4 (value)'])
    expect(diffStructure(fp(tabs()), fp(tabs(), ['Rates'])).places).toEqual(["Named range 'Rates' added"])
    expect(fp(tabs(), ['', 'Rates']).namedRanges).toEqual(['Rates'])
    expect(fingerprint({ namedRanges: [{}, { name: 7 }, null] } as unknown as SheetGrid).namedRanges).toEqual([])
    const wide = tabs()
    wide[2].columns = 27
    expect(diff(tabs(), wide).places).toEqual(["Tab 'Model Data' has 27 columns, was 26"])
    expect(diff(tabs(), edit(tabs(), 'Monthly Model', 7, 'B', 30)).places).toEqual(['Monthly Model!B7 (value)'])
  })

  it('ignores a dragged Model Data formula and new evidence rows', () => {
    const dragged = tabs()
    dragged[2].rows = modelDataRows(300)
    dragged[5].rows = evidenceRows('Peec Snapshot', 400)
    expect(diff(tabs(), dragged).total).toBe(0)
  })

  it('caps places at 20 and counts all', () => {
    let many = tabs()
    for (const letter of COLS.slice(0, 25)) many = edit(many, 'Model Data', 2, letter, `h ${letter}`)
    const d = diff(tabs(), many)
    expect(d.total).toBe(25)
    expect(d.places).toHaveLength(20)
    expect(d.problems).toHaveLength(1)
    expect(d.problems[0].message).toContain('25 places')
    expect(d.problems[0].message).toContain('and 5 more')
  })

  it('never puts formula or cell text in the message', () => {
    let changed = edit(tabs(), 'Model Data', 9, 'E', '=SECRETFN(A9)')
    changed = edit(changed, 'Inputs', 16, 'C', 'SECRET CELL TEXT')
    changed = edit(changed, 'Model Data', 3, 'C', 'SECRET HEADER')
    const d = diff(tabs(), changed)
    expect(d.problems).toHaveLength(1)
    const p = d.problems[0]
    expect(p.kind).toBe('structure')
    expect(p.key).toBe('structure')
    for (const secret of ['SECRET', 'R[0]C', 'LOG10', '=']) expect(p.message).not.toContain(secret)
    for (const place of d.places) expect(p.message).toContain(place)
    expect(p.detail).toContain('SECRETFN')
    expect(p.detail).toContain('SECRET CELL TEXT')
  })
})

describe('fingerprint and the pin scan agree', () => {
  it('a full grid with prospect rows fingerprints to a pin the scan passes', () => {
    const s = fp(tabs())
    expect(scanPin(s)).toEqual([])
    expect(pinRefusal(inputsRows(), s)).toBeNull()
    for (const text of PROSPECT_TEXT) expect(pinJson(s)).not.toContain(text)
  })

  it('a formula typed over on Model Data makes the pin refuse', () => {
    const s = fp(edit(tabs(), 'Model Data', 9, 'E', 42))
    expect(scanPin(s)).toEqual(['Model Data!E9'])
    expect(pinRefusal(inputsRows(), s)).toBe(PIN_REFUSALS.scan)
  })
})
