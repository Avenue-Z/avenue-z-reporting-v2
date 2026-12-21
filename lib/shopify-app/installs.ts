import { and, eq, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { shopifyInstalls as installs } from '@/lib/db/schema'

// One row per store that has the shared app. Every write is a single statement: the neon-http driver holds no
// transaction or lock between statements, so the ordering rules live in each statement's WHERE or CASE.
const HOUR_MS = 3_600_000
// Shopify sends shop/redact 48 hours after an uninstall. One more hour, so an open just before that uninstall still
// counts as a live store: without a recorded uninstall, keeping a store that left is safer than deleting one that stayed.
const REDACT_LAST_OPEN_MS = 49 * HOUR_MS
const MISSED_REDACT_AFTER_MS = 3 * 24 * HOUR_MS
const PURGE_AFTER_MS = 14 * 24 * HOUR_MS
const SHOP_PATTERN = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/

/** Lowercases and checks the domain, so a caller that skipped its own check cannot write anything else. */
function cleanShop(shop: string): string {
  const s = shop.trim().toLowerCase()
  if (s.length > 255 || !SHOP_PATTERN.test(s)) throw new Error('not a myshopify.com domain')
  return s
}

function cleanDate(d: Date): Date {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) throw new Error('invalid date')
  return d
}

/**
 * Records that the store opened the app, at the time Shopify issued its ID token (not our clock, so an open and an
 * uninstall are ordered by Shopify's times however late either is written). An open after a recorded uninstall starts a
 * new install and cancels any deletion; one at or before it changes neither. requestRedact always records an uninstall,
 * so that one comparison covers both. last_opened_at only moves forward. Reports whether the store is linked.
 */
export async function recordOpen(shop: string, issuedAt: Date): Promise<{ linked: boolean }> {
  const domain = cleanShop(shop)
  cleanDate(issuedAt)
  const reopened = sql`excluded.last_opened_at > ${installs.uninstalledAt}`
  const rows = await db.insert(installs)
    .values({ shopDomain: domain, installedAt: issuedAt, lastOpenedAt: issuedAt })
    .onConflictDoUpdate({
      target: installs.shopDomain,
      set: {
        installedAt: sql`case when ${reopened} then excluded.installed_at else ${installs.installedAt} end`,
        lastOpenedAt: sql`greatest(${installs.lastOpenedAt}, excluded.last_opened_at)`,
        uninstalledAt: sql`case when ${reopened} then null else ${installs.uninstalledAt} end`,
        redactRequestedAt: sql`case when ${reopened} then null else ${installs.redactRequestedAt} end`,
      },
    })
    .returning({ clientId: installs.clientId })
  return { linked: rows[0]?.clientId != null }
}

/**
 * Marks an uninstall, unless the store opened the app after it (a late delivery) or one is already recorded. The time is
 * X-Shopify-Triggered-At, which the signature does not cover: a replayed signed body with a later time is NOT stopped here.
 * The route's body check only stops one store's body being used against another store.
 */
export async function markUninstalled(shop: string, triggeredAt: Date): Promise<void> {
  const domain = cleanShop(shop)
  cleanDate(triggeredAt)
  await db.update(installs).set({ uninstalledAt: triggeredAt })
    .where(and(eq(installs.shopDomain, domain), isNull(installs.uninstalledAt), lt(installs.lastOpenedAt, triggeredAt)))
}

/**
 * Records Shopify's shop/redact request. A recorded uninstall is proof the store left (an open after it clears it), so the
 * request applies. Without one the uninstall webhook may have been lost, or the store may have come back since: it applies
 * only if the last open is over 49 hours older, and then stands in for the uninstall too. The first request time stays.
 * Returns false when it changed nothing: a live store, or one with no row.
 */
export async function requestRedact(shop: string, triggeredAt: Date): Promise<boolean> {
  const domain = cleanShop(shop)
  cleanDate(triggeredAt)
  const rows = await db.update(installs).set({
    redactRequestedAt: sql`coalesce(${installs.redactRequestedAt}, ${triggeredAt.toISOString()}::timestamptz)`,
    uninstalledAt: sql`coalesce(${installs.uninstalledAt}, ${triggeredAt.toISOString()}::timestamptz)`,
  }).where(and(
    eq(installs.shopDomain, domain),
    or(isNotNull(installs.uninstalledAt), lt(installs.lastOpenedAt, new Date(triggeredAt.getTime() - REDACT_LAST_OPEN_MS))),
  )).returning({ shopDomain: installs.shopDomain })
  return rows.length > 0
}

/**
 * Queues the deletion of stores uninstalled over 3 days ago whose shop/redact never came (Shopify stops retrying after
 * about 4 hours). With the 14 days below and a daily run, a row is gone at most 19 days after its uninstall. Returns how many.
 */
export async function queueMissedRedacts(now: Date): Promise<number> {
  cleanDate(now)
  const queued = await db.update(installs).set({ redactRequestedAt: now })
    .where(and(isNull(installs.redactRequestedAt), lt(installs.uninstalledAt, new Date(now.getTime() - MISSED_REDACT_AFTER_MS))))
    .returning({ shopDomain: installs.shopDomain })
  return queued.length
}

/** Deletes the rows whose redact request is over 14 days old. Returns how many. */
export async function purgeRedacted(now: Date): Promise<number> {
  cleanDate(now)
  const gone = await db.delete(installs)
    .where(and(isNotNull(installs.redactRequestedAt), lt(installs.redactRequestedAt, new Date(now.getTime() - PURGE_AFTER_MS))))
    .returning({ shopDomain: installs.shopDomain })
  return gone.length
}

/** The store linked to a client, or null if none, or if it has uninstalled. */
export async function shopForClient(clientId: string): Promise<string | null> {
  const rows = await db.select({ shopDomain: installs.shopDomain }).from(installs)
    .where(and(eq(installs.clientId, clientId), isNull(installs.uninstalledAt)))
    .limit(1)
  return rows[0]?.shopDomain ?? null
}
