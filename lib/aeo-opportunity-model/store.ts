import { and, desc, eq, isNull, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { cleanSearch } from '@/components/aeo-outbound/search-text'
import { isConstraintViolation } from '@/lib/aeo-outbound/store'
import { db } from '@/lib/db/client'
import { aeoOpportunityDrafts as drafts, aeoOpportunityRuns as runs, aeoOpportunityVersions as versions } from '@/lib/db/schema'
import { DEFAULT_HORIZON } from './model'
import { presentationSchema, type Presentation } from './presentation'
import { BUILTIN_MODEL_ID } from './sheet/config'

/**
 * Saving a version deletes the draft it came from in the same batch (spec 9). With no draft nothing is deleted.
 * The delete is scoped to the opportunity being saved: a new opportunity's draft has no run, a new version's draft has
 * that run. So a stray draft id from another opportunity deletes nothing.
 * It also matches the draft revision the saving tab holds (Paul review fix 2). When another tab moved the draft on, the
 * version still saves and the draft is kept with its newer edits (ruling R15), and one line says so, ids only.
 */
export async function saveVersion({ id, runId, presentation, fingerprint, staff, draft }: {
  id: string; runId: string | null; presentation: Presentation; fingerprint: string; staff: string
  draft: { id: string; revision: number } | null
}): Promise<string | null> {
  const opportunityId = runId ?? id
  const { project, brand, domain } = presentation.prospect
  const savedAt = new Date()
  const write = db.insert(versions).values({ id, runId: opportunityId, payload: presentation, fingerprint, savedAt, savedBy: staff })
  const ownDraft = (own: { id: string; revision: number }) => db.delete(drafts)
    .where(and(eq(drafts.id, own.id), runId === null ? isNull(drafts.runId) : eq(drafts.runId, runId), eq(drafts.revision, own.revision)))
    .returning({ id: drafts.id })
  const clear = draft === null ? [] : [ownDraft(draft)]
  try {
    // Neon HTTP executes each batch in one transaction, including on a duplicate version ID. The batch answers each
    // statement's result in order (drizzle-orm neon-http session.js:131-132), so the delete's rows come last.
    const results: unknown[] = runId === null
      ? await db.batch([db.insert(runs).values({ id, project, brand, domain, createdAt: savedAt, createdBy: staff }), write, ...clear])
      : await db.batch([write, ...clear])
    const deleted = results.at(-1)
    if (draft !== null && Array.isArray(deleted) && deleted.length === 0) {
      console.error(`[aeo-opportunity-model] save kept its draft reason=draft-moved draft=${draft.id} run=${runId ?? 'none'}`)
    }
    return id
  } catch (error) {
    if (!isConstraintViolation(error, 'aeo_opportunity_versions_pkey') && !isConstraintViolation(error, 'aeo_opportunity_runs_pkey')) throw error
    const [previous] = await db.select({ runId: versions.runId, fingerprint: versions.fingerprint, savedBy: versions.savedBy })
      .from(versions).where(eq(versions.id, id)).limit(1)
    if (!(previous?.runId === opportunityId && previous.fingerprint === fingerprint && previous.savedBy === staff)) return null
    // The replay of a save that landed: the draft goes too, at the same revision. Harmless if it is already gone, so
    // nothing is logged here: the save that landed already said whether it kept the draft.
    if (draft !== null) await ownDraft(draft)
    return id
  }
}

export async function getSavedVersion(id: string) {
  const [row] = await db.select().from(versions).where(eq(versions.id, id)).limit(1)
  if (!row) return null
  const { payload, ...metadata } = row
  return { ...metadata, presentation: presentationSchema.parse(payload) }
}

/**
 * The rates id a run's latest version was saved on (its `modelRates.id`, or the built-in id when it recorded none, as the
 * old "Prepare another version" page worked it out), or null when the run has no version. Read only. A draft made from a
 * saved version uses it to say "The model has changed since this version was saved." (sheet-sync spec :237).
 */
export async function latestRunModelId(runId: string): Promise<string | null> {
  const [row] = await db.select({ id: sql<string | null>`${versions.payload} #>> '{modelRates,id}'` }).from(versions)
    .where(eq(versions.runId, runId)).orderBy(desc(versions.savedAt), desc(versions.id)).limit(1)
  if (!row) return null
  return row.id ?? BUILTIN_MODEL_ID
}

export async function recordPresented(id: string, staff: string) {
  const [updated] = await db.update(versions).set({ presentedAt: new Date(), presentedBy: staff })
    .where(and(eq(versions.id, id), isNull(versions.presentedAt))).returning({ id: versions.id })
  if (updated) return true
  const [alreadyPresented] = await db.select({ id: versions.id }).from(versions).where(eq(versions.id, id)).limit(1)
  return Boolean(alreadyPresented)
}

/** Who reviewed a version, first one wins: two people at once both get the one that was stored. Null is no such version. */
export async function recordReviewed(id: string, staff: string): Promise<{ reviewedBy: string; reviewedAt: Date } | null> {
  const review = { reviewedBy: versions.reviewedBy, reviewedAt: versions.reviewedAt }
  const [updated] = await db.update(versions).set({ reviewedAt: new Date(), reviewedBy: staff })
    .where(and(eq(versions.id, id), isNull(versions.reviewedAt))).returning(review)
  const [row] = updated ? [updated] : await db.select(review).from(versions).where(eq(versions.id, id)).limit(1)
  return row?.reviewedBy && row.reviewedAt ? { reviewedBy: row.reviewedBy, reviewedAt: row.reviewedAt } : null
}

export const HUB_PAGE_SIZE = 50
export const HUB_TABS = ['all', 'drafts', 'saved', 'presented'] as const
export type HubTab = (typeof HUB_TABS)[number]
export type HubCursor = { updatedAt: string; id: string }
/** One hub row (spec 5.1). A saved opportunity with an open draft is one row, its run, with `draftInProgress`. */
export type HubRow = {
  kind: 'draft' | 'run'; id: string; runId: string | null; brand: string; domain: string
  status: 'Draft' | 'Saved' | 'Presented'; draftInProgress: boolean; step: string | null; evidenceLoaded: boolean
  /** The newest version's headline, read under the scenario it was saved on, and the months it totals. */
  headline: { scenario: string; label: string; value: string; months: number } | null; versionCount: number
  matches: 'Suggested' | 'Checked' | 'None yet' | 'Sample data'; updatedAt: string; updatedBy: string
  /** The country code: a run's from its newest version, a draft's its own. */
  market: string
  /** The newest version, the one Open shows (its headline is the row's). Null on a draft row. */
  latestVersionId: string | null
  /** The open draft: a draft row's own id, a run's open draft, or null when the run has none. */
  draftId: string | null
}

/** The hub's keyset cursor. The list action checks a request with it too, so a bad cursor is an answer, never a throw. */
export const hubCursorSchema = z.object({ updatedAt: z.iso.datetime(), id: z.uuid() })
const TAB_STATUS: Record<Exclude<HubTab, 'all'>, HubRow['status']> = { drafts: 'Draft', saved: 'Saved', presented: 'Presented' }

/**
 * Drafts and saved opportunities as one list (spec 5.1 and 9). Never reads the evidence column or a whole payload out:
 * evidence is only tested for presence and by a path test, payload only through JSON path extracts.
 * Status: Draft is a draft with no run, Presented a run with any version presented, Saved any other run.
 * A run's last change is its newest version, or its open draft when that changed later.
 * updated_at is cut to milliseconds, the precision of the ISO cursor, so a cursor never skips a row.
 */
function hubSql(): SQL {
  return sql`
    with latest as (
      select distinct on (v.run_id) v.run_id, v.id as version_id, v.saved_at, v.saved_by,
        v.payload ->> 'version' as payload_version,
        v.payload #>> '{source,suggestedCount}' as suggested_count,
        v.payload #>> '{inputs,scenario}' as headline_scenario,
        v.payload #> array['report', 'results', (v.payload #>> '{inputs,scenario}'), 'headline'] ->> 'label' as headline_label,
        v.payload #> array['report', 'results', (v.payload #>> '{inputs,scenario}'), 'headline'] ->> 'value' as headline_value,
        v.payload #>> '{report,months}' as headline_months,
        v.payload #>> '{prospect,market}' as market
      from aeo_opportunity_versions v
      order by v.run_id, v.saved_at desc, v.id desc
    ),
    totals as (
      select v.run_id, count(*)::int as version_count, bool_or(v.presented_at is not null) as presented
      from aeo_opportunity_versions v group by v.run_id
    ),
    hub as (
      select 'draft' as kind, d.id, null::uuid as run_id,
        coalesce(d.prospect ->> 'brand', '') as brand, coalesce(d.prospect ->> 'domain', '') as domain,
        coalesce(d.prospect ->> 'project', '') as project,
        'Draft' as status, false as draft_in_progress, d.step, (d.evidence is not null) as evidence_loaded,
        null::text as headline_scenario, null::text as headline_label, null::text as headline_value, null::text as headline_months, 0 as version_count,
        case
          when d.source ->> 'kind' = 'sample' then 'Sample data'
          when d.evidence is null then 'None yet'
          when d.evidence @? '$.rows[*] ? (@.matchStatus == "suggested")' then 'Suggested'
          else 'Checked'
        end as matches,
        date_trunc('milliseconds', d.updated_at) as updated_at, d.updated_by,
        null::uuid as latest_version_id, d.id as draft_id, coalesce(d.prospect ->> 'market', 'US') as market
      from aeo_opportunity_drafts d
      where d.run_id is null
      union all
      select 'run', r.id, r.id, r.brand, r.domain, r.project,
        case when t.presented then 'Presented' else 'Saved' end, (o.id is not null), null, false,
        l.headline_scenario, l.headline_label, l.headline_value, l.headline_months, t.version_count,
        case
          when l.payload_version is distinct from '2' then 'Sample data'
          when coalesce(l.suggested_count::int, 0) > 0 then 'Suggested'
          else 'Checked'
        end,
        date_trunc('milliseconds', case when o.updated_at > l.saved_at then o.updated_at else l.saved_at end),
        case when o.updated_at > l.saved_at then o.updated_by else l.saved_by end,
        l.version_id, o.id, coalesce(l.market, 'US')
      from aeo_opportunity_runs r
      join latest l on l.run_id = r.id
      join totals t on t.run_id = r.id
      left join aeo_opportunity_drafts o on o.run_id = r.id
    )`
}

/** Brand, domain, project and the last editor; %, _ and backslash match literally (the Outbound rule, lib/aeo-outbound/store.ts). */
function searchWhere(q: string | null): SQL {
  if (!q) return sql`true`
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  return sql`(brand ilike ${pattern} or domain ilike ${pattern} or project ilike ${pattern} or updated_by ilike ${pattern})`
}

type HubSqlRow = {
  kind: 'draft' | 'run'; id: string; run_id: string | null; brand: string; domain: string; status: HubRow['status']
  draft_in_progress: boolean; step: string | null; evidence_loaded: boolean
  headline_scenario: string | null; headline_label: string | null; headline_value: string | null; headline_months: string | null
  version_count: number; matches: HubRow['matches']; updated_at: string; updated_by: string
  latest_version_id: string | null; draft_id: string | null; market: string
}

export async function listOpportunities(i: { tab: HubTab; q?: string; before?: HubCursor }): Promise<{
  rows: HubRow[]; counts: Record<HubTab, number>; next: HubCursor | null
}> {
  const q = cleanSearch(i.q)
  const before = i.before === undefined ? null : hubCursorSchema.parse(i.before)
  const tab = i.tab === 'all' ? sql`true` : sql`status = ${TAB_STATUS[i.tab]}`
  const below = before
    ? sql`(updated_at < ${before.updatedAt}::timestamptz or (updated_at = ${before.updatedAt}::timestamptz and id < ${before.id}::uuid))`
    : sql`true`
  const [page, totals] = await Promise.all([
    db.execute(sql`${hubSql()}
      select kind, id, run_id, brand, domain, status, draft_in_progress, step, evidence_loaded, headline_scenario, headline_label, headline_value, headline_months,
        version_count, matches, to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as updated_at, updated_by,
        latest_version_id, draft_id, market
      from hub where ${tab} and ${searchWhere(q)} and ${below}
      order by hub.updated_at desc, id desc limit ${HUB_PAGE_SIZE + 1}`),
    db.execute(sql`${hubSql()} select status, count(*)::int as n from hub where ${searchWhere(q)} group by status`),
  ])
  const found = page.rows as HubSqlRow[]
  const rows = found.slice(0, HUB_PAGE_SIZE).map((r): HubRow => ({
    kind: r.kind, id: r.id, runId: r.run_id, brand: r.brand, domain: r.domain, status: r.status,
    draftInProgress: r.draft_in_progress, step: r.step, evidenceLoaded: r.evidence_loaded,
    headline: r.headline_scenario === null || r.headline_label === null || r.headline_value === null
      ? null : { scenario: r.headline_scenario, label: r.headline_label, value: r.headline_value, months: Number(r.headline_months ?? DEFAULT_HORIZON) },
    versionCount: r.version_count, matches: r.matches, updatedAt: r.updated_at, updatedBy: r.updated_by,
    latestVersionId: r.latest_version_id, draftId: r.draft_id, market: r.market,
  }))
  const byStatus = new Map((totals.rows as { status: HubRow['status']; n: number }[]).map((r) => [r.status, r.n]))
  const drafts = byStatus.get('Draft') ?? 0
  const saved = byStatus.get('Saved') ?? 0
  const presented = byStatus.get('Presented') ?? 0
  const last = rows.at(-1)
  return {
    rows,
    counts: { all: drafts + saved + presented, drafts, saved, presented },
    next: found.length > HUB_PAGE_SIZE && last ? { updatedAt: last.updatedAt, id: last.id } : null,
  }
}
