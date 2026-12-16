import { and, eq, isNotNull, isNull, lt, sql } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { shopifyInstalls as installs } from '@/lib/db/schema'

// One row per store that has the shared app. Every write is a single statement: the neon-http driver holds no
// transaction or lock between statements, so the ordering rules live in each statement's WHERE or CASE.
const HOUR_MS = 3_600_000
// Shopify sends shop/redact 48 hours after an uninstall; one hour of slack for the clock.
const REDACT_AFTER_UNINSTALL_MS = 47 * HOUR_MS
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
 * Records that the store opened the app. A first open, or an open after an uninstall or a redact request, starts a new
 * install; any other open only moves last_opened_at forward. Reports whether the store is linked to a client.
 */
export async function recordOpen(shop: string, now: Date): Promise<{ linked: boolean }> {
  const domain = cleanShop(shop)
  cleanDate(now)
  const rows = await db.insert(installs)
    .values({ shopDomain: domain, installedAt: now, lastOpenedAt: now })
    .onConflictDoUpdate({
      target: installs.shopDomain,
      set: {
        installedAt: sql`case when ${installs.uninstalledAt} is not null or ${installs.redactRequestedAt} is not null then excluded.installed_at else ${installs.installedAt} end`,
        lastOpenedAt: sql`greatest(${installs.lastOpenedAt}, excluded.last_opened_at)`,
        uninstalledAt: null,
        redactRequestedAt: null,
      },
    })
    .returning({ clientId: installs.clientId })
  return { linked: rows[0]?.clientId != null }
}

/** Marks an uninstall, unless the store opened the app after it (a late or replayed webhook) or one is already recorded. */
export async function markUninstalled(shop: string, triggeredAt: Date): Promise<void> {
  const domain = cleanShop(shop)
  cleanDate(triggeredAt)
  await db.update(installs).set({ uninstalledAt: triggeredAt })
    .where(and(eq(installs.shopDomain, domain), isNull(installs.uninstalledAt), lt(installs.lastOpenedAt, triggeredAt)))
}

/**
 * Records Shopify's shop/redact request, which arrives 48 hours after an uninstall, so it also stands in for an uninstall
 * webhook that never came. Ignored if the store opened the app within those 47 hours or later. The first request time stays.
 */
export async function requestRedact(shop: string, triggeredAt: Date): Promise<void> {
  const domain = cleanShop(shop)
  cleanDate(triggeredAt)
  await db.update(installs).set({
    redactRequestedAt: sql`coalesce(${installs.redactRequestedAt}, ${triggeredAt.toISOString()}::timestamptz)`,
    uninstalledAt: sql`coalesce(${installs.uninstalledAt}, ${triggeredAt.toISOString()}::timestamptz)`,
  }).where(and(
    eq(installs.shopDomain, domain),
    lt(installs.lastOpenedAt, new Date(triggeredAt.getTime() - REDACT_AFTER_UNINSTALL_MS)),
  ))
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
