'use server'

import { updateTag } from 'next/cache'
import { eq, sql, type SQL } from 'drizzle-orm'
import { db } from '@/lib/db/client'
import { clients, sectionTemplates } from '@/lib/db/schema'
import { getClientBySlug, getSectionTemplate } from '@/lib/db/queries'
import { auth } from '@/auth'
import { canEditDashboard, isInternalStaff } from '@/lib/dashboard/permissions'
import { applyClientVisible, CLIENT_HIDEABLE_BLOCK_VIEW_KEYS, INTERNAL_ONLY_BLOCKS, INTERNAL_ONLY_BLOCK_VIEW_KEYS, applyFreeze, applyPinVersion, applyUnfreeze, computeFreeze, computePromotion, freezeViolations, mergePreservingSharedParts, promotionViolations, validateSectionOverride } from '@/lib/report-sections/mutations'
import { REGISTRIES } from '@/lib/report-sections/registries'
import { lookup } from '@/lib/report-sections/registry'
import { resolveSection } from '@/lib/report-sections/resolve'
import type { PartRegistry, ReportSectionConfig } from '@/lib/report-sections/types'
import { SHARED_PARTS } from '@/components/report-sections/shared/parts/registry'
import { AEO_OVERVIEW_V2_TEMPLATE } from '@/components/report-sections/peec-ai/template'
import { AEO_V2_CONFIG_KEY } from '@/lib/report-sections/aeo-design-from'

type Result = { ok: true } | { ok: false; error: string }

// The pure cores (applyPinVersion / computeFreeze / applyFreeze / applyUnfreeze)
// live in lib/report-sections/mutations.ts — unit-tested there, and kept out of
// this `'use server'` module (which may only export async functions).

async function authorize(slug: string): Promise<Result & { cfg?: ReportSectionConfig }> {
  const session = await auth()
  if (!session?.user) return { ok: false, error: 'unauthenticated' }
  // canEditDashboard's real signature is (role, clientSlug, targetSlug) — not
  // (session, client) as the brief assumed. role/clientSlug come off session.user.
  if (!canEditDashboard(session.user.role, session.user.clientSlug, slug)) {
    return { ok: false, error: 'forbidden' }
  }
  const client = await getClientBySlug(slug)
  if (!client) return { ok: false, error: 'client not found' }
  return { ok: true, cfg: client.reportSectionConfig ?? {} }
}

const CONTENT_IMPACT = 'peec-ai:content-impact'

/** `next` (a jsonb config) with one setting taken from the stored row: kept when stored (re-creating its section if `next`
 *  lacks it or it isn't an object), dropped when not. With none stored and a section that isn't an object, `next` as it is.
 *  `section` and `key` go into the SQL as text, so they must be constants. */
function withStored(next: SQL, section: 'peec-ai' | typeof CONTENT_IMPACT, key: 'designFrom' | 'clientHidden'): SQL {
  const [at, s, k] = [`'{${section}}'`, `'${section}'`, `'${key}'`].map((text) => sql.raw(text))
  const stored = sql`(${clients.reportSectionConfig} -> ${s} -> ${k})`
  const mine = sql`(case when jsonb_typeof(n.c -> ${s}) = 'object' then n.c -> ${s} end)`
  return sql`(select case
    when ${stored} is null then coalesce(jsonb_set(n.c, ${at}, ${mine} - ${k}), n.c)
    else jsonb_set(n.c, ${at}, coalesce(${mine}, '{}'::jsonb) || jsonb_build_object(${k}, ${stored}))
  end from (select ${next} as c) n)`
}

async function persist(slug: string, cfg: ReportSectionConfig): Promise<Result> {
  // `cfg` is built from getClientBySlug, cached ~5min. Two settings must not be undone by a save that started from an older
  // row: ['peec-ai'].designFrom, which scripts/set-aeo-design-from.ts writes outside the app, and Content Impact's
  // clientHidden, which hides a section from a client. So in this same UPDATE the stored value of each wins.
  const next = sql`${JSON.stringify(cfg)}::jsonb`
  const reportSectionConfig = withStored(withStored(next, 'peec-ai', 'designFrom'), CONTENT_IMPACT, 'clientHidden')
  await db.update(clients).set({ reportSectionConfig, updatedAt: new Date() }).where(eq(clients.slug, slug))
  // Same targeted bust as saveDashboardConfig: getClientBySlug is cached ~5min via
  // the 'db' tag, so without this the next render re-reads the stale config.
  updateTag('db')
  return { ok: true }
}

export async function pinVersion(
  slug: string,
  section: string,
  partId: string,
  version: number,
): Promise<Result> {
  const a = await authorize(slug)
  if (!a.ok) return a
  if (!lookup(REGISTRIES[section], partId, version)) {
    return { ok: false, error: `unknown part ${partId}@${version}` }
  }
  return persist(slug, applyPinVersion(a.cfg!, section, partId, version))
}

export async function freezeSection(slug: string, section: string): Promise<Result> {
  const a = await authorize(slug)
  if (!a.ok) return a
  const template = await getSectionTemplate(section)
  if (!template) return { ok: false, error: `no template for ${section}` }
  const violations = freezeViolations(template, a.cfg![section], REGISTRIES[section])
  if (violations.length > 0) {
    return { ok: false, error: 'cannot freeze: unpublished version(s): ' + violations.join(', ') }
  }
  const snapshot = computeFreeze(template, a.cfg![section])
  return persist(slug, applyFreeze(a.cfg!, section, snapshot))
}

export async function unfreezeSection(slug: string, section: string): Promise<Result> {
  const a = await authorize(slug)
  if (!a.ok) return a
  return persist(slug, applyUnfreeze(a.cfg!, section))
}

/** Validates and persists a raw section-override payload for a client. */
export async function saveReportSectionConfig(slug: string, section: string, raw: unknown): Promise<Result> {
  const a = await authorize(slug)
  if (!a.ok) return a
  if (raw && typeof raw === 'object' && 'clientVisible' in raw) {
    return { ok: false, error: 'clientVisible is set with setClientVisible' }
  }
  if (raw && typeof raw === 'object' && 'clientHidden' in raw) {
    return { ok: false, error: 'clientHidden is set with setClientHidden' }
  }
  if (raw && typeof raw === 'object' && 'kpis' in raw) {
    return { ok: false, error: 'kpis is set with setAeoKpis' }
  }
  if (raw && typeof raw === 'object' && 'designFrom' in raw) {
    return { ok: false, error: 'designFrom is set with scripts/set-aeo-design-from.ts' }
  }
  // The new AEO Overview's template is code, not a section_templates row: check its extraParts against that.
  const template = section === AEO_V2_CONFIG_KEY ? AEO_OVERVIEW_V2_TEMPLATE : await getSectionTemplate(section)
  const templateIds = (template?.order ?? []).map((p) => p.id)
  let parsedSection: ReportSectionConfig[string]
  try {
    parsedSection = validateSectionOverride(section, raw, REGISTRIES, templateIds, SHARED_PARTS as unknown as PartRegistry<unknown>)[section]
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
  return persist(slug, { ...a.cfg!, [section]: mergePreservingSharedParts(a.cfg![section], parsedSection) })
}

/** Opens or closes an internal-only block for one client's viewers. INTERNAL_ADMIN only. */
export async function setClientVisible(
  slug: string,
  viewKey: string,
  blockId: string,
  visible: boolean,
): Promise<Result> {
  const session = await auth()
  if (!session?.user) return { ok: false, error: 'unauthenticated' }
  if (session.user.role !== 'INTERNAL_ADMIN') return { ok: false, error: 'forbidden' }
  if (!(INTERNAL_ONLY_BLOCKS as readonly string[]).includes(blockId)) {
    return { ok: false, error: `unknown internal-only block ${blockId}` }
  }
  // A server action takes whatever the wire sends: check the shape, and only the block's own viewKey.
  if (typeof visible !== 'boolean') return { ok: false, error: 'invalid' }
  if (viewKey !== INTERNAL_ONLY_BLOCK_VIEW_KEYS[blockId as keyof typeof INTERNAL_ONLY_BLOCK_VIEW_KEYS]) {
    return { ok: false, error: 'invalid' }
  }
  const client = await getClientBySlug(slug)
  if (!client) return { ok: false, error: 'client not found' }
  return persist(slug, applyClientVisible(client.reportSectionConfig ?? {}, viewKey, blockId, visible))
}

/** Hides a block from one client's viewers, or shows it to them again. Internal staff only, analysts included. */
export async function setClientHidden(
  slug: string,
  viewKey: string,
  blockId: string,
  hidden: boolean,
): Promise<Result> {
  const session = await auth()
  if (!session?.user) return { ok: false, error: 'unauthenticated' }
  if (!isInternalStaff(session.user.role)) return { ok: false, error: 'forbidden' }
  // A server action takes whatever the wire sends: only a block that can be hidden, under its own viewKey.
  if (!Object.hasOwn(CLIENT_HIDEABLE_BLOCK_VIEW_KEYS, blockId) || viewKey !== CLIENT_HIDEABLE_BLOCK_VIEW_KEYS[blockId]) {
    return { ok: false, error: 'invalid' }
  }
  if (typeof hidden !== 'boolean') return { ok: false, error: 'invalid' }
  // Writes only this list, from the row as it is in the database now (as setAeoKpis does), because persist keeps the stored one.
  // A config, section or list that isn't of its type starts empty.
  const stored = clients.reportSectionConfig
  const cfg = sql`(case when jsonb_typeof(${stored}) = 'object' then ${stored} else '{}'::jsonb end)`
  const section = sql`(case when jsonb_typeof(${stored} -> ${viewKey}::text) = 'object' then ${stored} -> ${viewKey}::text else '{}'::jsonb end)`
  const list = sql`(case when jsonb_typeof(${stored} -> ${viewKey}::text -> 'clientHidden') = 'array' then ${stored} -> ${viewKey}::text -> 'clientHidden' else '[]'::jsonb end)`
  const clientHidden = sql`((${list} - ${blockId}::text) || ${JSON.stringify(hidden ? [blockId] : [])}::jsonb)`
  const updated = await db
    .update(clients)
    .set({
      reportSectionConfig: sql`${cfg} || jsonb_build_object(${viewKey}::text, ${section} || jsonb_build_object('clientHidden', ${clientHidden}))`,
      updatedAt: new Date(),
    })
    .where(eq(clients.slug, slug))
    .returning({ slug: clients.slug })
  if (updated.length === 0) return { ok: false, error: 'client not found' }
  updateTag('db')
  return { ok: true }
}

/**
 * Promotes one or more part version pins from a source client's resolved section
 * into the canonical section template. Restricted to INTERNAL_ADMIN.
 *
 * By default only the version pin is moved. Pass opts.labels/opts.thresholds to
 * also lift those fields from the source resolution.
 *
 * Logs old→new per part, then upserts the sectionTemplates row and busts the
 * 'db' cache tag.
 */
export async function promoteToTemplate(
  section: string,
  fromSlug: string,
  partIds: string[],
  opts: { labels?: boolean; thresholds?: boolean } = {},
): Promise<Result> {
  const session = await auth()
  if (!session?.user) return { ok: false, error: 'unauthenticated' }
  if (session.user.role !== 'INTERNAL_ADMIN') return { ok: false, error: 'unauthorized' }

  const source = await getClientBySlug(fromSlug)
  if (!source) return { ok: false, error: 'source client not found' }

  const template = await getSectionTemplate(section)
  if (!template) return { ok: false, error: `no template for ${section}` }

  const sourceResolved = resolveSection(template, source.reportSectionConfig?.[section])
  const next = computePromotion(template, sourceResolved, partIds, opts)

  const violations = promotionViolations(next, REGISTRIES[section])
  if (violations.length > 0) {
    return { ok: false, error: 'cannot promote: unpublished version(s): ' + violations.join(', ') }
  }

  for (const id of partIds) {
    const before = template.order.find((p) => p.id === id)?.version
    const after = next.order.find((p) => p.id === id)?.version
    console.log(`[promote] ${section}/${id}: v${before ?? '?'} -> v${after ?? '?'} (from ${fromSlug})`)
  }

  await db
    .insert(sectionTemplates)
    .values({
      sectionSlug: section,
      composition: next,
      updatedBy: session.user.email ?? null,
      promotedFrom: fromSlug,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: sectionTemplates.sectionSlug,
      set: {
        composition: next,
        updatedBy: session.user.email ?? null,
        promotedFrom: fromSlug,
        updatedAt: new Date(),
      },
    })

  updateTag('db')
  return { ok: true }
}
