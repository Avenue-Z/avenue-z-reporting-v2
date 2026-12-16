// scripts/aeo-model-sheet-pin.mts
// Read only. Reads the AEO Opportunity Model sheet once and writes lib/aeo-opportunity-model/sheet/structure.json,
// the pinned copy the hourly check compares the workbook against. It never writes to, formats, shares or protects the
// sheet: readModelSheet is its only call to Google (two GETs, readonly scope).
//
// It refuses to write, and exits 1, unless AEO_MODEL_SHEET_ID is set, the Inputs values pass the parser, every Inputs
// label is on exactly one row, and the pin holds no cell the watch leaves out (lib/aeo-opportunity-model/sheet/pin.ts).
// It prints counts, the structure hash and one fixed line, never a value, label, formula or token.
//
// Run from the repo root:
//   AEO_MODEL_SHEET_ID=<model workbook id> npx tsx --env-file=.env.local scripts/aeo-model-sheet-pin.mts
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PIN_REFUSALS, pinJson, pinRefusal } from '../lib/aeo-opportunity-model/sheet/pin'
import { readModelSheet, SheetReadError } from '../lib/aeo-opportunity-model/sheet/read'
import { fingerprint, structureHash } from '../lib/aeo-opportunity-model/sheet/structure'

const PIN_PATH = 'lib/aeo-opportunity-model/sheet/structure.json'

async function main(): Promise<number> {
  const sheetId = process.env.AEO_MODEL_SHEET_ID?.trim()
  if (!sheetId) {
    console.error(PIN_REFUSALS.sheetId)
    return 1
  }

  let read: Awaited<ReturnType<typeof readModelSheet>>
  try {
    read = await readModelSheet(sheetId)
  } catch (e) {
    console.error(`refused: the sheet read failed, reason=${e instanceof SheetReadError ? e.reason : 'unknown'}.`)
    return 1
  }

  const structure = fingerprint(read.grid)
  const refusal = pinRefusal(read.inputs, structure)
  if (refusal) {
    console.error(refusal)
    return 1
  }

  writeFileSync(join(process.cwd(), PIN_PATH), pinJson(structure))
  console.log(`tabs: ${structure.tabs.length}`)
  console.log(`formula columns: ${Object.keys(structure.formulas).length}`)
  console.log(`structure hash: ${structureHash(structure)}`)
  console.log('wrote structure.json')
  return 0
}

main().then(
  (code) => process.exit(code),
  () => {
    console.error('refused: unexpected error, nothing written.')
    process.exit(1)
  },
)
