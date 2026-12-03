// @vitest-environment node
// The issue-row actions end to end: the real actions, row-key lookup (view.ts) and store against a real Postgres engine
// (PGlite, in memory) with migration 0033 applied, the pattern of lib/technical-audit/store.test.ts. Only the session,
// the client lookup, the issue map and revalidation are replaced. The browser names a row; every key written here is
// built on the server. `db.batch` runs its statements in order here, without neon's single transaction.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import type { SourceIssue } from '@/lib/technical-audit/types'

const h = vi.hoisted(() => ({
  db: null as unknown as Record<string, unknown>,
  issueMap: new Map() as Map<string, { key: string; name: string }>,
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/technical-audit/issue-map', () => ({ loadIssueMap: async () => h.issueMap }))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: async (slug: string) =>
    ({ 'a-client': { id: CLIENT, slug }, 'b-client': { id: OTHER, slug } } as Record<string, unknown>)[slug] ?? null,
  getCommentaryForView: async () => [],
}))
vi.mock('@/lib/db/client', () => ({
  db: new Proxy({}, {
    get: (_t, k) => {
      if (k === 'batch') return async (qs: PromiseLike<unknown>[]) => { const out: unknown[] = []; for (const q of qs) out.push(await q); return out }
      const v = h.db[k as string]
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(h.db) : v
    },
  }),
}))

import { auth } from '@/auth'

type Actions = typeof import('./tech-audit')
type Store = typeof import('@/lib/technical-audit/store')
type View = typeof import('@/lib/technical-audit/view')
let actions: Actions
let store: Store
let view: View
let pg: PGlite
const CLIENT = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const NOW = new Date('2026-12-15T12:00:00Z')
const ROW_CHANGED = 'This row has changed. Reload the page and try again.'
const count = async (where = 'true') =>
  Number((await pg.query<{ n: string }>(`SELECT count(*) AS n FROM tech_audit_issue_overrides WHERE ${where}`)).rows[0].n)
const sf = (nativeName: string, urlCount = 40): SourceIssue => ({ source: 'sf', nativeName, nativeSeverity: 'Issue', urlCount })
const ahrefs = (nativeName: string, urlCount = 50): SourceIssue => ({ source: 'ahrefs', nativeName, nativeSeverity: 'Error', urlCount })

/** A published snapshot for `clientId` on `date` holding exactly these SF and Ahrefs issue rows. */
async function snapshot(date: string, issues: SourceIssue[], clientId = CLIENT): Promise<string> {
  const { id } = await store.ensureSnapshot(clientId, { date, folderId: `f-${date}` })
  for (const source of ['sf', 'ahrefs'] as const) {
    await store.completeRun(clientId, id, source, new Uint8Array([1]), { issues: issues.filter((i) => i.source === source) })
  }
  await store.setSnapshotStatus(clientId, id, 'published', 'p@avenuez.com')
  return id
}

const hide = (snapshotId: string, issueKey: string, hidden = true) =>
  actions.setIssueHidden({ clientSlug: 'a-client', snapshotId, issueKey, hidden })
const note = (snapshotId: string, issueKey: string, text: string | null) =>
  actions.setIssueOverride({ clientSlug: 'a-client', snapshotId, issueKey, note: text })
const clientRows = async (date: string) => (await view.loadTechAuditView('a-client', date, 'client', NOW))!.issues
const clientKeys = async (date: string) => (await clientRows(date)).map((i) => i.key)
const teamRow = async (date: string, key: string) =>
  (await view.loadTechAuditView('a-client', date, 'team', NOW))!.issues.find((i) => i.key === key)!

beforeAll(async () => {
  pg = new PGlite({ serializers: { 17: (x: unknown) => String(x) }, parsers: { 17: (x: string) => x } })
  await pg.exec(`CREATE TABLE "clients" ("id" uuid PRIMARY KEY);`)
  const sql = readFileSync(join(process.cwd(), 'drizzle', '0033_technical_audit.sql'), 'utf8')
  for (const s of sql.split('--> statement-breakpoint').map((x) => x.trim()).filter(Boolean)) {
    // 0033 also adds columns to the real clients table; the stub only needs its id.
    if (/ALTER TABLE "clients"/.test(s)) continue
    await pg.exec(s)
  }
  const schema = await import('@/lib/db/schema')
  h.db = drizzle(pg, { schema }) as unknown as Record<string, unknown>
  store = await import('@/lib/technical-audit/store')
  view = await import('@/lib/technical-audit/view')
  actions = await import('./tech-audit')
})

beforeEach(async () => {
  await pg.exec(`TRUNCATE "tech_audit_snapshots", "tech_audit_issue_overrides", "clients" CASCADE;`)
  await pg.exec(`INSERT INTO "clients" ("id") VALUES ('${CLIENT}'), ('${OTHER}');`)
  h.issueMap = new Map()
  vi.mocked(auth).mockResolvedValue({ user: { email: 'writer@avenuez.com', role: 'INTERNAL_ANALYST' } } as never)
})

describe('Thomas round 2: the server builds the keys, so no map size or name length blocks Hide', () => {
  test('a map with 120 names for one key: Hide stores every name hidden, Unhide clears them, the client sees the row again', async () => {
    h.issueMap = new Map(Array.from({ length: 120 }, (_, i) => [`sf:Name ${i}`, { key: 'k', name: 'K' }]))
    const id = await snapshot('2026-11-01', [sf('Name 0'), sf('Other')])
    expect(await hide(id, 'k')).toEqual({ ok: true })
    expect(await count(`hidden AND client_id = '${CLIENT}'`)).toBe(121) // 'k' plus every map name
    expect(await clientKeys('2026-11-01')).toEqual(['sf:Other'])
    expect(await hide(id, 'k', false)).toEqual({ ok: true })
    expect(await count('hidden')).toBe(0)
    expect(await clientKeys('2026-11-01')).toEqual(['k', 'sf:Other'])
  })

  test('a map name over 300 characters, and an unmapped row whose native name is 2,500 characters, can both be hidden', async () => {
    const long = `Very long Screaming Frog issue name ${'x'.repeat(400)}`
    const longer = 'y'.repeat(2_500)
    h.issueMap = new Map([[`sf:${long}`, { key: 'k', name: 'K' }]])
    const id = await snapshot('2026-11-01', [sf(long), sf(longer), sf('Other')])
    expect(await hide(id, 'k')).toEqual({ ok: true })
    expect(await hide(id, `sf:${longer}`)).toEqual({ ok: true })
    expect(await count(`hidden AND issue_key IN ('k', 'sf:${long}', 'sf:${longer}')`)).toBe(3)
    expect(await clientKeys('2026-11-01')).toEqual(['sf:Other'])
  })

  test('an unknown row key, another client\'s snapshot and a malformed snapshot id are refused; nothing is written', async () => {
    h.issueMap = new Map([['sf:Foo', { key: 'foo', name: 'Foo' }]])
    const mine = await snapshot('2026-11-01', [sf('Foo')])
    const theirs = await snapshot('2026-11-01', [sf('Foo')], OTHER)
    const refusals = [
      [await hide(mine, 'nope'), ROW_CHANGED],
      [await hide(mine, 'sf:Foo'), ROW_CHANGED], // a contributor key is not the row key
      [await note(mine, 'nope', 'n'), ROW_CHANGED],
      [await hide(theirs, 'foo'), ROW_CHANGED],
      [await note(theirs, 'foo', 'n'), ROW_CHANGED],
      [await hide('not-a-uuid', 'foo'), 'invalid snapshot'],
      [await note("x'; drop", 'foo', 'n'), 'invalid snapshot'],
    ] as const
    for (const [r, error] of refusals) expect(r).toEqual({ ok: false, error })
    expect(await count()).toBe(0)
    expect(await store.getOverrides(OTHER)).toEqual([])
  })

  test('the map changed since the page loaded (key renamed, or a map without the row): reload message, nothing written', async () => {
    h.issueMap = new Map([['ahrefs:A', { key: 'k1', name: 'K' }], ['sf:S', { key: 'k1', name: 'K' }]])
    const id = await snapshot('2026-11-01', [ahrefs('A'), sf('S')])
    h.issueMap = new Map([['ahrefs:A', { key: 'k2', name: 'K' }], ['sf:S', { key: 'k2', name: 'K' }]])
    expect(await hide(id, 'k1')).toEqual({ ok: false, error: ROW_CHANGED })
    h.issueMap = new Map()
    expect(await note(id, 'k1', 'n')).toEqual({ ok: false, error: ROW_CHANGED })
    expect(await count()).toBe(0)
  })

  test('a note save is written to the note in effect and clears the row\'s other notes (keys built on the server)', async () => {
    const id = await snapshot('2026-11-01', [ahrefs('A'), sf('S')])
    expect(await note(id, 'ahrefs:A', 'ahrefs note')).toEqual({ ok: true })
    expect(await note(id, 'sf:S', 'sf note')).toEqual({ ok: true })
    await store.setHidden(CLIENT, ['ahrefs:A'], true, 'hider@avenuez.com')
    h.issueMap = new Map([['ahrefs:A', { key: 'k', name: 'K' }], ['sf:S', { key: 'k', name: 'K' }]])
    expect(await teamRow('2026-11-01', 'k')).toMatchObject({ note: 'sf note', hidden: true })
    expect(await note(id, 'k', 'merged')).toEqual({ ok: true })
    const rows = (await store.getOverrides(CLIENT)).sort((a, b) => a.issueKey.localeCompare(b.issueKey))
    expect(rows.map((r) => [r.issueKey, r.note, r.hidden])).toEqual([['ahrefs:A', null, true], ['sf:S', 'merged', false]])
    expect(await teamRow('2026-11-01', 'k')).toMatchObject({ note: 'merged', hidden: true })
  })
})

describe('Thomas round 3: one way to hide a row', () => {
  test('a hidden field sent to setIssueOverride is ignored; setIssueHidden\'s hide survives a key rename', async () => {
    h.issueMap = new Map([['ahrefs:A', { key: 'k1', name: 'K' }], ['sf:S', { key: 'k1', name: 'K' }]])
    const id = await snapshot('2026-11-01', [ahrefs('A'), sf('S')])
    const viaOverride = { clientSlug: 'a-client', snapshotId: id, issueKey: 'k1', hidden: true }
    expect(await actions.setIssueOverride(viaOverride as never)).toEqual({ ok: false, error: 'nothing to change' })
    expect(await actions.setIssueOverride({ ...viaOverride, note: 'n' } as never)).toEqual({ ok: true })
    expect(await count('hidden')).toBe(0)
    expect(await clientKeys('2026-11-01')).toEqual(['k1'])
    expect(await hide(id, 'k1')).toEqual({ ok: true })
    h.issueMap = new Map([['ahrefs:A', { key: 'k2', name: 'K' }], ['sf:S', { key: 'k2', name: 'K' }]])
    expect(await clientKeys('2026-11-01')).toEqual([])
  })
})

describe('round 1 sequences (Thomas findings 1-3) through the new action signatures', () => {
  test('finding 1: Unhide in a month missing one tool clears the hide for every month', async () => {
    h.issueMap = new Map([['ahrefs:A', { key: 'k', name: 'K' }], ['sf:S', { key: 'k', name: 'K' }]])
    const oct = await snapshot('2026-10-01', [ahrefs('A'), sf('S')])
    const nov = await snapshot('2026-11-01', [sf('S')])
    await snapshot('2026-12-01', [ahrefs('A'), sf('S')])
    expect(await hide(oct, 'k')).toEqual({ ok: true })
    expect((await teamRow('2026-11-01', 'k')).hidden).toBe(true)
    expect(await hide(nov, 'k', false)).toEqual({ ok: true })
    for (const date of ['2026-10-01', '2026-11-01', '2026-12-01']) {
      expect((await teamRow(date, 'k')).hidden, date).toBe(false)
      expect(await clientKeys(date), date).toEqual(['k'])
    }
  })

  test('finding 2: clearing the note in effect never brings back a note from a merged row', async () => {
    const id = await snapshot('2026-11-01', [ahrefs('A'), sf('S')])
    await note(id, 'ahrefs:A', 'ahrefs note')
    await note(id, 'sf:S', 'sf note')
    h.issueMap = new Map([['ahrefs:A', { key: 'k', name: 'K' }], ['sf:S', { key: 'k', name: 'K' }]])
    const clientNotes = async () => (await clientRows('2026-11-01')).map((i) => [i.key, i.note])
    expect(await clientNotes()).toEqual([['k', 'sf note']])
    expect(await note(id, 'k', '')).toEqual({ ok: true })
    expect(await clientNotes()).toEqual([['k', null]])
    expect((await store.getOverrides(CLIENT)).every((r) => r.note === null)).toBe(true)
  })

  test('finding 3: a hide survives a key rename plus a change of reporting tool', async () => {
    h.issueMap = new Map([['ahrefs:A', { key: 'k1', name: 'K' }], ['sf:S', { key: 'k1', name: 'K' }]])
    const oct = await snapshot('2026-10-01', [sf('S')])
    await snapshot('2026-11-01', [ahrefs('A')])
    expect(await hide(oct, 'k1')).toEqual({ ok: true })
    expect(await clientKeys('2026-11-01')).toEqual([])
    h.issueMap = new Map([['ahrefs:A', { key: 'k2', name: 'K' }], ['sf:S', { key: 'k2', name: 'K' }]])
    expect(await clientKeys('2026-11-01')).toEqual([])
    expect(await clientKeys('2026-10-01')).toEqual([])
    expect((await teamRow('2026-11-01', 'k2')).hidden).toBe(true)
  })
})

describe('GSC uploads end to end: the real exports through the real parser, store and view', () => {
  const fixture = (name: string) => readFileSync(join(process.cwd(), 'lib', 'technical-audit', '__fixtures__', name))
  const upload = (snapshotId: string, slot: string, name: string) => {
    const f = new FormData()
    for (const [k, v] of Object.entries({ clientSlug: 'a-client', snapshotId, slot })) f.set(k, v)
    f.set('file', new File([fixture(name)], 'renaissancebenefits.com-core-web-vitals-2026-12-02.xlsx'))
    return actions.uploadGscExport(f)
  }

  test('the three Renaissance exports fill their slots; the noindex reason maps through the built-in issue map', async () => {
    const { ISSUE_MAP_FALLBACK } = await import('@/lib/technical-audit/issue-map-fallback')
    h.issueMap = new Map(ISSUE_MAP_FALLBACK.map((r) => [`${r.source}:${r.native}`, { key: r.key, name: r.name }]))
    const id = await snapshot('2026-12-01', [])
    expect(await upload(id, 'gsc_indexing', 'gsc-page-indexing.xlsx')).toEqual({ ok: true })
    expect(await upload(id, 'gsc_cwv_mobile', 'gsc-cwv-mobile.xlsx')).toEqual({ ok: true })
    expect(await upload(id, 'gsc_cwv_desktop', 'gsc-cwv-desktop.xlsx')).toEqual({ ok: true })

    const v = (await view.loadTechAuditView('a-client', '2026-12-01', 'team', NOW))!
    expect(v.selected.gscExportDate).toBe('2026-12-02')
    expect(v.metrics).toMatchObject({
      gscIndexed: 1089, gscNotIndexed: 965,
      cwvMobilePoor: 0, cwvMobileNi: 0, cwvMobileGood: 191,
      cwvDesktopPoor: 0, cwvDesktopNi: 9, cwvDesktopGood: 182,
    })
    expect(v.runs.filter((r) => r.source.startsWith('gsc_')).every((r) => r.status === 'complete')).toBe(true)
    expect(v.issues.find((i) => i.key === 'noindex-pages')).toMatchObject({ severity: 'low', urls: 54, needsMapping: false })
    expect(v.issues.find((i) => i.key === 'cls-issue-more-than-0-1')).toMatchObject({ severity: 'medium', urls: 9, needsMapping: false })
    expect(v.issues.filter((i) => i.sources.includes('gsc_indexing'))).toHaveLength(13)
    expect(v.issues.filter((i) => i.needsMapping)).toEqual([])
  })

  test('the mobile export in the desktop slot is refused by name and writes nothing', async () => {
    const id = await snapshot('2026-12-01', [])
    expect(await upload(id, 'gsc_cwv_desktop', 'gsc-cwv-mobile.xlsx')).toEqual({
      ok: false, error: 'This is the Core Web Vitals mobile export; upload it in the mobile slot.',
    })
    const v = (await view.loadTechAuditView('a-client', '2026-12-01', 'team', NOW))!
    expect(v.selected.gscExportDate).toBeNull()
    expect(v.runs.find((r) => r.source === 'gsc_cwv_desktop')?.status).not.toBe('complete')
  })
})
