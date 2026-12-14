import { and, eq, inArray } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { aeoOpportunityProfoundVolumes as volumes } from '@/lib/db/schema'

/** A kept volume is asked again once it is older than this, counted from fetched_at. */
export const KEEP_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

export type KeptVolume = { volume: number; fetchedAt: string }

/**
 * The kept volumes for these keys in one month. A row older than KEEP_DAYS, or with a negative or
 * non-finite volume, reads as missing so the caller asks Profound again and replaces it. Keys arrive
 * normalized from the caller. No logging here: callers log.
 */
export async function readKeptVolumes(keys: string[], month: string, now: Date = new Date()): Promise<Map<string, KeptVolume>> {
  const out = new Map<string, KeptVolume>()
  const unique = [...new Set(keys)]
  if (unique.length === 0) return out
  const rows = await db.select().from(volumes).where(and(eq(volumes.month, month), inArray(volumes.keywordKey, unique)))
  const oldest = now.getTime() - KEEP_DAYS * DAY_MS
  for (const row of rows) {
    if (!Number.isFinite(row.volume) || row.volume < 0) continue
    if (row.fetchedAt.getTime() < oldest) continue
    out.set(row.keywordKey, { volume: row.volume, fetchedAt: row.fetchedAt.toISOString() })
  }
  return out
}

/** Keep one volume, replacing any earlier one for the same key and month. */
export async function keepVolume(row: { keywordKey: string; month: string; volume: number; fetchedAt: Date }): Promise<void> {
  await db.insert(volumes).values(row).onConflictDoUpdate({
    target: [volumes.keywordKey, volumes.month],
    set: { volume: row.volume, fetchedAt: row.fetchedAt },
  })
}

export type VolumeStore = { readKept: typeof readKeptVolumes; keep: typeof keepVolume }
export const volumeStore: VolumeStore = { readKept: readKeptVolumes, keep: keepVolume }
