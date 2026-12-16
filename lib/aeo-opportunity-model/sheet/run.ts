import { runSheetCheck, type CheckReport, type SheetStore } from './check'
import { readModelSheet } from './read'
import { postSlack } from './slack'
import { markPosted, readSheetState, releaseLease, takeLease, writeCheck } from './state-store'
import type { Structure } from './structure'
import pinFile from './structure.json'

/** Server only. Wires the real dependencies for one sheet check (cron route and the Settings button). */

const store: SheetStore = { readSheetState, takeLease, releaseLease, writeCheck, markPosted }
const STALE_MS = 60 * 60 * 1000

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The committed pin, or null when the file is null or does not have the Structure shape (an open pin problem). */
export function parsePin(raw: unknown): Structure | null {
  if (!isRecord(raw)) return null
  const { tabs, namedRanges, formulas, values, overwritten } = raw
  if (!Array.isArray(tabs) || !Array.isArray(namedRanges) || !Array.isArray(overwritten)) return null
  if (!isRecord(formulas) || !isRecord(values)) return null
  return raw as unknown as Structure
}

export async function checkModelSheet(now: Date = new Date()): Promise<CheckReport> {
  return runSheetCheck({
    env: { AEO_MODEL_SHEET_SYNC: process.env.AEO_MODEL_SHEET_SYNC, AEO_MODEL_SHEET_ID: process.env.AEO_MODEL_SHEET_ID },
    read: readModelSheet,
    pinned: parsePin(pinFile),
    store,
    post: postSlack,
    log: (line) => console.info(line),
  }, now)
}

/** True when the sheet was never checked or the last check is older than an hour. */
export function checkIfStale(checkedAt: Date | null, now: Date): boolean {
  return checkedAt === null || now.getTime() - checkedAt.getTime() > STALE_MS
}
