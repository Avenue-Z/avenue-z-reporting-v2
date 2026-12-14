import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { aeoOpportunityProfoundVolumes as volumes } from '@/lib/db/schema'

/** A kept volume is asked again once it is older than this, counted from fetched_at. */
export const KEEP_DAYS = 30
/**
 * Paul's review of #755: Profound does not say whether a finished month's figure is revised, and the first days after a
 * month ends are when a partial figure is likeliest. So an answer fetched before EARLY_DAYS have passed since its month
 * ended is asked again after EARLY_KEEP_DAYS instead. Months end at 00:00 UTC on the 1st, as profoundMonthWindow counts.
 */
export const EARLY_DAYS = 7
export const EARLY_KEEP_DAYS = 1
const DAY_MS = 24 * 60 * 60 * 1000

/** How long a row is served, in days. A month the store cannot read gets the short keep. */
function keepDays(month: string, fetchedAt: Date): number {
  const [year, monthNumber] = month.split('-').map(Number)
  // Date.UTC counts months from 0, so monthNumber is already the month after: this is the instant the month ended.
  const ended = Date.UTC(year, monthNumber, 1)
  if (!Number.isFinite(ended)) return EARLY_KEEP_DAYS
  return fetchedAt.getTime() < ended + EARLY_DAYS * DAY_MS ? EARLY_KEEP_DAYS : KEEP_DAYS
}

export type KeptVolume = { volume: number; fetchedAt: string }

/**
 * The kept volumes for these keys in one month, under one set of request settings (profoundSettingsKey). A row older
 * than its keep (KEEP_DAYS, or EARLY_KEEP_DAYS when fetched in the month's early days), or with a negative or
 * non-finite volume, reads as missing so the caller asks Profound again and replaces it. Keys arrive normalized from
 * the caller. No logging here: callers log.
 */
export async function readKeptVolumes(keys: string[], month: string, settingsKey: string, now: Date = new Date()): Promise<Map<string, KeptVolume>> {
  const out = new Map<string, KeptVolume>()
  const unique = [...new Set(keys)]
  if (unique.length === 0) return out
  const rows = await db.select().from(volumes)
    .where(and(eq(volumes.month, month), eq(volumes.settingsKey, settingsKey), inArray(volumes.keywordKey, unique)))
  for (const row of rows) {
    if (!Number.isFinite(row.volume) || row.volume < 0) continue
    if (row.fetchedAt.getTime() < now.getTime() - keepDays(row.month, row.fetchedAt) * DAY_MS) continue
    out.set(row.keywordKey, { volume: row.volume, fetchedAt: row.fetchedAt.toISOString() })
  }
  return out
}

/** Keep one volume, replacing any earlier one for the same key, month and settings. */
export async function keepVolume(row: { keywordKey: string; month: string; settingsKey: string; volume: number; fetchedAt: Date }): Promise<void> {
  await db.insert(volumes).values(row).onConflictDoUpdate({
    target: [volumes.keywordKey, volumes.month, volumes.settingsKey],
    set: { volume: row.volume, fetchedAt: row.fetchedAt },
  })
}

export type VolumeStore = { readKept: typeof readKeptVolumes; keep: typeof keepVolume }
export const volumeStore: VolumeStore = { readKept: readKeptVolumes, keep: keepVolume }
