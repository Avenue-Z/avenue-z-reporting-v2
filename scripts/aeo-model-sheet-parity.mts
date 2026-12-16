// scripts/aeo-model-sheet-parity.mts
// Read only, on request, never in CI (audit finding 8, part c). Reads the AEO Opportunity Model workbook's rows and
// expected cells (PARITY_RANGES in lib/aeo-opportunity-model/sheet/parity.ts) in one values:batchGet GET with the
// spreadsheets.readonly scope, runs the rows through the app's own code and compares every expected cell. It never
// writes to, formats, shares or protects the sheet, and it writes no file.
//
// It runs on the sheet's own rates and lifts, read from Inputs by the sync's own parser (parityModel, parse-inputs.ts),
// never the built-in ones. Inputs that don't parse stop the run with FAIL and the problem keys, never the values.
// It checks every row of Model Data!Q5:Q104, Summary!B8:B9, Monthly Model!C17 (12-month demand) and D17:W17
// (visibility, exposure, visits, customers and the two values for Low, Base and High), and Topic View!B5:F7.
//
// This file and parity.ts hold cell references only, never a figure from the workbook. The output is one line per cell:
// "pass <cell>", "FAIL <cell> expected=<n> actual=<n>" with that cell's two numbers, or "gap <cell> (<reason>, not
// counted)" for a cell the check can't compare yet. It never prints a row, a term, a topic name or a visibility that
// matched, nor any token. The total line names each distinct gap reason. Today's reasons:
// - Inputs!C16:D19 blank: Base and High exposure, visits, customers and values read 0 (L17:P17, S17:W17).
// - LTV or CPC in Inputs!B20:B21 not a number: the value cells H17:I17, O17:P17, V17:W17 read #VALUE! and are not read,
//   and Topic View F needs the LTV too.
// - Base column Inputs!C15:C20 not all numbers: Topic View D:F read the Base column.
// Once those cells are filled, the cells count like every other.
//
// Exit 0 when every counted cell passes. Exit 1 on any failed cell, a failed read, Inputs that don't parse, or a cell the
// run cannot use.
//
// Run from the repo root (GOOGLE_SERVICE_ACCOUNT_KEY comes from .env.local):
//   AEO_MODEL_SHEET_ID=<model workbook id> npx tsx --env-file=.env.local scripts/aeo-model-sheet-parity.mts
//
// --corrected (issue 711) answers what the check above can't: do Base, High and the value cells match once the blank
// cells are filled? It reads the workbook's formulas and works them out here (sheet/workbook.ts). First every formula must
// give Google's own answer on the sheet as it is, or the run stops. Then it fills the blanks in memory only, works the
// workbook out again and compares every cell, so nothing is a gap. LTV and CPC are illustrative where the sheet has none.
import { checkParity, formatResult, formatSummary, ParityInputError, PARITY_RANGES, parityModel, summarizeParity, type ParityValues } from '../lib/aeo-opportunity-model/sheet/parity'
import { correctBlanks, differsFromSheet, gridCells, parityValuesOf } from '../lib/aeo-opportunity-model/sheet/corrected'
import { readModelSheet, readValueRanges, SheetReadError } from '../lib/aeo-opportunity-model/sheet/read'

// Illustrative until the team agrees them (issue 711). Used only where the sheet holds no number.
const ILLUSTRATIVE = { lifetimeRevenue: 1000, costPerClick: 4 }

/** The workbook with its blanks filled, or null when the calculator doesn't give Google's own answers first. */
async function correctedValues(sheetId: string): Promise<ParityValues | null> {
  const cells = gridCells((await readModelSheet(sheetId)).grid)
  const tabs = [...new Set(Object.keys(cells).map((address) => address.slice(0, address.lastIndexOf('!'))))]
  const answers = await readValueRanges(sheetId, tabs.map((tab) => `'${tab}'!A1:Z1000`))
  const live: Record<string, unknown> = {}
  answers.forEach((rows, t) => rows.forEach((row, r) => row.forEach((value, c) => {
    live[`${tabs[t]}!${String.fromCharCode(65 + c)}${r + 1}`] = value
  })))
  const { checked, differs } = differsFromSheet(cells, live)
  console.log(`formulas: ${checked} worked out here, ${differs.length} not matching Google's own answer`)
  if (differs.length > 0) {
    console.error(`FAIL the calculator can't be trusted on ${differs.slice(0, 20).join(', ')}`)
    return null
  }
  const corrected = correctBlanks(cells, ILLUSTRATIVE)
  console.log(`filled in memory: ${corrected.filled.join(', ')}`)
  return parityValuesOf(corrected.cells)
}

async function main(): Promise<number> {
  const sheetId = process.env.AEO_MODEL_SHEET_ID?.trim()
  if (!sheetId) {
    console.error('refused: AEO_MODEL_SHEET_ID is not set.')
    return 1
  }

  let values: ParityValues
  try {
    if (process.argv.includes('--corrected')) {
      const corrected = await correctedValues(sheetId)
      if (corrected === null) return 1
      values = corrected
    } else {
      const keys = Object.keys(PARITY_RANGES) as (keyof typeof PARITY_RANGES)[]
      const read = await readValueRanges(sheetId, keys.map((key) => PARITY_RANGES[key]))
      values = Object.fromEntries(keys.map((key, i) => [key, read[i]])) as ParityValues
    }
  } catch (e) {
    console.error(`FAIL the sheet read failed, reason=${e instanceof SheetReadError ? e.reason : 'unknown'}.`)
    return 1
  }

  // The sheet's own rates and lifts, through the sync's parser. A problem names its key, never the value.
  const model = parityModel(values)
  if (!model.ok) {
    console.error(`FAIL the Inputs tab did not parse, keys=${model.keys.join(' | ')}`)
    return 1
  }

  let results: ReturnType<typeof checkParity>
  try {
    results = checkParity(values, model.rates, model.lifts)
  } catch (e) {
    // A ParityInputError names the cell and the reason only. Anything else is reported without its message.
    console.error(e instanceof ParityInputError ? `FAIL ${e.message}` : 'FAIL the comparison stopped on an unexpected error.')
    return 1
  }

  for (const result of results) console.log(formatResult(result))
  const s = summarizeParity(results)
  console.log(formatSummary(s))
  return s.exitCode
}

main().then(
  (code) => process.exit(code),
  () => {
    console.error('FAIL unexpected error.')
    process.exit(1)
  },
)
