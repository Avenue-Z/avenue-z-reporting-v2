// scripts/aeo-model-sheet-parity.mts
// Read only, on request, never in CI (audit finding 8, part c). Reads the AEO Opportunity Model workbook's rows and
// expected cells (PARITY_RANGES in lib/aeo-opportunity-model/sheet/parity.ts) in one values:batchGet GET with the
// spreadsheets.readonly scope, runs the rows through the app's own code and compares every expected cell. It never
// writes to, formats, shares or protects the sheet, and it writes no file.
//
// This file and parity.ts hold cell references only, never a figure from the workbook. The output is one line per cell:
// "pass <cell>", or "FAIL <cell> expected=<n> actual=<n>" with that cell's two numbers. It never prints a row, a term, a
// topic name or a visibility that matched, nor any token.
//
// Base and High exposure, visits and customers (Monthly Model!L17:N17 and S17:U17) read 0 while the workbook's
// Inputs!C16:D19 are blank. While those cells are blank, a mismatch there prints as "gap" and does not count toward the
// exit code. Once they are filled, those cells count like every other.
//
// Exit 0 when every counted cell passes. Exit 1 on any failed cell, a failed read, or a cell the run cannot use.
//
// Run from the repo root (GOOGLE_SERVICE_ACCOUNT_KEY comes from .env.local):
//   AEO_MODEL_SHEET_ID=<model workbook id> npx tsx --env-file=.env.local scripts/aeo-model-sheet-parity.mts
import { checkParity, formatResult, ParityInputError, PARITY_RANGES, summarizeParity, type ParityValues } from '../lib/aeo-opportunity-model/sheet/parity'
import { readValueRanges, SheetReadError } from '../lib/aeo-opportunity-model/sheet/read'

async function main(): Promise<number> {
  const sheetId = process.env.AEO_MODEL_SHEET_ID?.trim()
  if (!sheetId) {
    console.error('refused: AEO_MODEL_SHEET_ID is not set.')
    return 1
  }

  const keys = Object.keys(PARITY_RANGES) as (keyof typeof PARITY_RANGES)[]
  let read: unknown[][][]
  try {
    read = await readValueRanges(sheetId, keys.map((key) => PARITY_RANGES[key]))
  } catch (e) {
    console.error(`FAIL the sheet read failed, reason=${e instanceof SheetReadError ? e.reason : 'unknown'}.`)
    return 1
  }
  const values = Object.fromEntries(keys.map((key, i) => [key, read[i]])) as ParityValues

  let results: ReturnType<typeof checkParity>
  try {
    results = checkParity(values)
  } catch (e) {
    // A ParityInputError names the cell and the reason only. Anything else is reported without its message.
    console.error(e instanceof ParityInputError ? `FAIL ${e.message}` : 'FAIL the comparison stopped on an unexpected error.')
    return 1
  }

  for (const result of results) console.log(formatResult(result))
  const s = summarizeParity(results)
  console.log(`cells: ${s.checked} checked, ${s.passed} passed, ${s.failed} failed, ${s.gaps} expected gaps (Inputs!C16:D19 blank, not counted)`)
  return s.exitCode
}

main().then(
  (code) => process.exit(code),
  () => {
    console.error('FAIL unexpected error.')
    process.exit(1)
  },
)
