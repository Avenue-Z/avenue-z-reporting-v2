import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import fixture from './fixtures/inputs-2026-12-08.json'
import pinFile from './structure.json'
import { INPUT_ROWS } from './parse-inputs'
import {
  isStructure,
  labelsNotFoundOnce,
  PIN_REFUSALS,
  pinJson,
  pinRefusal,
  scanPin,
  structureColumnA,
} from './pin'
import { structureHash, type Structure } from './structure'

// Hand-built structures and the committed pin only. Never the live sheet.

type Rows = unknown[][]

const inputs = (): Rows => JSON.parse(JSON.stringify(fixture)) as Rows

/** The fixture's column A labels as pinned values, the way `fingerprint` records them. */
function labelValues(rows: Rows = inputs()): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  rows.forEach((r, i) => {
    if (typeof r[0] === 'string' && r[0] !== '') out[`Inputs!A${i + 1}`] = r[0]
  })
  return out
}

function clean(): Structure {
  return {
    tabs: [
      { title: 'Summary', columns: 26 },
      { title: 'Inputs', columns: 26 },
      { title: 'Model Data', columns: 26 },
      { title: 'Monthly Model', columns: 26 },
      { title: 'Topic View', columns: 26 },
      { title: 'Peec Snapshot', columns: 26 },
    ],
    namedRanges: [],
    formulas: { 'Model Data!E': ['=LOG10(R[0]C[-3]+1)'], 'Summary!B': ["=SUM('Monthly Model'!D5:D16)"] },
    values: {
      ...labelValues(),
      'Inputs!C14': 'Low',
      'Inputs!E16': 'model guidance text',
      'Inputs!C20': 'model text',
      'Inputs!B24': 'model note',
      'Model Data!A4': 'Prompt',
      'Model Data!T4': 'Notes',
      'Monthly Model!A4': 'Month',
      'Monthly Model!A5': 1,
      'Monthly Model!B16': 12,
      'Monthly Model!B1000': 996,
      'Topic View!A4': 'Topic',
      'Peec Snapshot!A4': 'Prompt',
    },
    overwritten: [],
  }
}

const withValue = (key: string, v: unknown = 'FAKE prospect'): Structure => {
  const s = clean()
  s.values[key] = v
  return s
}

describe('scanPin', () => {
  it('passes a structure that holds only watched cells', () => {
    expect(scanPin(clean())).toEqual([])
  })

  it('fails a planted prospect value on an Inputs label row', () => {
    for (const key of ['Inputs!B4', 'Inputs!F5', 'Inputs!Z6', 'Inputs!B8', 'Inputs!B10', 'Inputs!B20', 'Inputs!E21']) {
      expect(scanPin(withValue(key)), key).toEqual([key])
    }
  })

  it('fails a live rate cell, which the watch leaves out too', () => {
    for (const key of ['Inputs!B7', 'Inputs!B9', 'Inputs!B15', 'Inputs!C15', 'Inputs!D15', 'Inputs!E15', 'Inputs!B16', 'Inputs!B19']) {
      expect(scanPin(withValue(key, 0.5)), key).toEqual([key])
    }
  })

  it('fails an Inputs value past column Z', () => {
    expect(scanPin(withValue('Inputs!AA30', 'x'))).toEqual(['Inputs!AA30'])
  })

  it('follows the labels when rows are inserted above them', () => {
    const s = clean()
    s.values = {}
    for (const [k, v] of Object.entries(labelValues())) s.values[`Inputs!A${Number(k.slice('Inputs!A'.length)) + 3}`] = v
    // Project Name is now on row 7, so B7 is left out and B4 is an ordinary row.
    expect(scanPin({ ...s, values: { ...s.values, 'Inputs!B7': 'FAKE' } })).toEqual(['Inputs!B7'])
    expect(scanPin({ ...s, values: { ...s.values, 'Inputs!B4': 'x' } })).toEqual([])
  })

  it('fails a Model Data, Topic View or Monthly Model value below row 4', () => {
    for (const key of ['Model Data!T5', 'Model Data!H104', 'Topic View!A5', 'Monthly Model!C5', 'Monthly Model!B1001']) {
      expect(scanPin(withValue(key)), key).toEqual([key])
    }
  })

  it('fails an evidence tab value below row 4', () => {
    expect(scanPin(withValue('Peec Snapshot!A5'))).toEqual(['Peec Snapshot!A5'])
    expect(scanPin(withValue('Profound Demand!B9'))).toEqual(['Profound Demand!B9'])
    expect(scanPin(withValue('Ahrefs Context!C12'))).toEqual(['Ahrefs Context!C12'])
  })

  it('fails a value on a tab the watch never reads by value', () => {
    expect(scanPin(withValue('Summary!B2'))).toEqual(['Summary!B2'])
  })

  it('fails a key it cannot read', () => {
    expect(scanPin(withValue('no address'))).toEqual(['no address'])
    expect(scanPin(withValue('Inputs!B'))).toEqual(['Inputs!B'])
    expect(scanPin(withValue('Inputs!B0'))).toEqual(['Inputs!B0'])
  })

  it('fails a non-empty overwritten list', () => {
    expect(scanPin({ ...clean(), overwritten: ['Model Data!E7'] })).toEqual(['Model Data!E7'])
  })

  it('reads a tab name that holds a ! by its last one', () => {
    expect(scanPin(withValue('Odd!Tab!A1'))).toEqual(['Odd!Tab!A1'])
  })
})

describe('scanPin on formulas', () => {
  const withFormula = (key: string, formulas: string[]): Structure => {
    const s = clean()
    s.formulas[key] = formulas
    return s
  }

  it('passes formulas whose quoted text is all on the allowlist', () => {
    const s = withFormula('Model Data!L', ['=IF(ISNUMBER(R[0]C[-3]),"Profound",IF(ISNUMBER(R[0]C[-1]),"Ahrefs proxy","Missing"))'])
    s.formulas['Summary!B'] = ['=IF(Inputs!$B$8="Low",1,IF(Inputs!$B$8="Base",2,3))', '=COUNTIF(A1:A9,">0")', '=IF(A1="","",A1)']
    expect(scanPin(s)).toEqual([])
  })

  it('fails any formula on an evidence tab, by key only', () => {
    for (const tab of ['Peec Snapshot', 'Profound Demand', 'Ahrefs Context']) {
      const out = scanPin(withFormula(`${tab}!C`, ['=R[0]C[-1]']))
      expect(out, tab).toEqual([`${tab}!C`])
    }
  })

  it('fails a formula holding a quoted literal not on the allowlist, by key only', () => {
    const out = scanPin(withFormula('Topic View!B', ['="FAKE Acme"']))
    expect(out).toEqual(['Topic View!B'])
    expect(out.join(' ')).not.toContain('Acme')
    expect(scanPin(withFormula('Model Data!L', ['=IF(A1="High","x","")']))).toEqual(['Model Data!L'])
  })

  it('reads a doubled quote inside a literal as part of it', () => {
    expect(scanPin(withFormula('Summary!C', ['="Low"""']))).toEqual(['Summary!C'])
    expect(scanPin(withFormula('Summary!C', ['=""""']))).toEqual(['Summary!C'])
  })

  it('ignores a quoted sheet name and fails an unbalanced literal', () => {
    expect(scanPin(withFormula('Summary!C', ["='Peec Snapshot'!R[0]C[0]"]))).toEqual([])
    expect(scanPin(withFormula('Summary!C', ['="FAKE']))).toEqual(['Summary!C'])
  })

  it('refuses the pin through pinRefusal too', () => {
    expect(pinRefusal(inputs(), withFormula('Peec Snapshot!A', ['=1']))).toBe(PIN_REFUSALS.scan)
  })
})

describe('labelsNotFoundOnce', () => {
  it('is empty when every label is on exactly one row', () => {
    expect(labelsNotFoundOnce(inputs().map((r) => r[0]))).toEqual([])
  })

  it('lists a renamed, missing or doubled label', () => {
    const a = inputs().map((r) => r[0])
    a[3] = 'Project'
    a[30] = ' brand name: '
    expect(labelsNotFoundOnce(a)).toEqual(['Project Name', 'Brand Name'])
  })

  it('reads the pinned Inputs column A back into rows', () => {
    const a = structureColumnA(clean())
    expect(a[3]).toBe('Project Name')
    expect(labelsNotFoundOnce(a)).toEqual([])
  })
})

describe('pinRefusal', () => {
  it('allows a pin when the inputs parse, every label is found once and the scan is clean', () => {
    expect(pinRefusal(inputs(), clean())).toBeNull()
  })

  it('refuses when the inputs do not parse', () => {
    const rows = inputs()
    rows[15][1] = 'text'
    expect(pinRefusal(rows, clean())).toBe(PIN_REFUSALS.inputs)
  })

  it('refuses when a label the parser does not read is renamed in the inputs', () => {
    const rows = inputs()
    rows[3][0] = 'Project'
    expect(pinRefusal(rows, clean())).toBe(PIN_REFUSALS.labels)
  })

  it('refuses when a label is doubled in the inputs', () => {
    const rows = inputs()
    rows.push(['Brand Name', 'FAKE'])
    expect(pinRefusal(rows, clean())).toBe(PIN_REFUSALS.labels)
  })

  it('refuses when the structure lost a label the inputs still have', () => {
    const s = clean()
    delete s.values['Inputs!A6']
    expect(pinRefusal(inputs(), s)).toBe(PIN_REFUSALS.labels)
  })

  it('refuses when the structure would hold a cell the watch leaves out', () => {
    expect(pinRefusal(inputs(), withValue('Model Data!T5'))).toBe(PIN_REFUSALS.scan)
    expect(pinRefusal(inputs(), { ...clean(), overwritten: ['Model Data!E7'] })).toBe(PIN_REFUSALS.scan)
  })

  it('never puts a value in a refusal', () => {
    for (const m of Object.values(PIN_REFUSALS)) expect(m).not.toMatch(/FAKE|Project Name/)
  })
})

describe('pinJson', () => {
  it('writes sorted keys, two-space indent and a trailing newline, and reads back the same structure', () => {
    const s = clean()
    const text = pinJson(s)
    expect(text.endsWith('}\n')).toBe(true)
    expect(text.split('\n')[1]).toBe('  "formulas": {')
    const back = JSON.parse(text) as Structure
    expect(back).toEqual(s)
    expect(structureHash(back)).toBe(structureHash(s))
    const keys = Object.keys(back.values)
    expect(keys).toEqual([...keys].sort())
  })

  it('keeps array order, which is meaningful for tabs', () => {
    const back = JSON.parse(pinJson(clean())) as Structure
    expect(back.tabs.map((t) => t.title)).toEqual(clean().tabs.map((t) => t.title))
  })
})

describe('isStructure', () => {
  it('accepts a full structure and refuses odd shapes', () => {
    expect(isStructure(clean())).toBe(true)
    expect(isStructure(null)).toBe(false)
    expect(isStructure({ ...clean(), tabs: [{ title: 1, columns: 2 }] })).toBe(false)
    expect(isStructure({ ...clean(), formulas: { 'A!B': 'x' } })).toBe(false)
    expect(isStructure({ ...clean(), overwritten: [1] })).toBe(false)
    expect(isStructure({ ...clean(), namedRanges: {} })).toBe(false)
    expect(isStructure({ ...clean(), values: [] })).toBe(false)
  })
})

describe('the committed pin', () => {
  const raw: unknown = pinFile

  it('is null or a structure that holds no prospect cells', () => {
    if (raw === null) return
    expect(isStructure(raw)).toBe(true)
    const s = raw as Structure
    expect(scanPin(s)).toEqual([])
    expect(s.overwritten).toEqual([])
  })

  it('finds every Inputs label exactly once among its own Inputs!A values', () => {
    if (raw === null) return
    const s = raw as Structure
    expect(labelsNotFoundOnce(structureColumnA(s))).toEqual([])
    expect(INPUT_ROWS.length).toBe(14)
  })

  it('is written in the pin script\'s stable form', () => {
    const text = readFileSync(join(__dirname, 'structure.json'), 'utf-8')
    if (raw === null) {
      expect(text.trim()).toBe('null')
      return
    }
    expect(text).toBe(pinJson(raw as Structure))
  })
})
