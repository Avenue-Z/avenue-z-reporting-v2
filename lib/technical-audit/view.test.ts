import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { MetricsRow, RunRow, SnapshotRow } from './store'

const h = vi.hoisted(() => ({
  getClientBySlug: vi.fn(),
  getSnapshots: vi.fn(),
  getSnapshotBundle: vi.fn(),
  getOverrides: vi.fn(),
  getCommentaryForViewPrefix: vi.fn(),
  issueMap: new Map() as Map<string, { key: string; name: string }>,
}))
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: h.getClientBySlug, getCommentaryForViewPrefix: h.getCommentaryForViewPrefix }))
vi.mock('./store', () => ({ getSnapshots: h.getSnapshots, getSnapshotBundle: h.getSnapshotBundle, getOverrides: h.getOverrides }))
vi.mock('./issue-map', () => ({ loadIssueMap: async () => h.issueMap }))

import { loadTechAuditView, rowOverrideKeys } from './view'
import { ISSUE_MAP_FALLBACK } from './issue-map-fallback'

const snap = (date: string, status: 'draft' | 'published' = 'published', over: Partial<SnapshotRow> = {}): SnapshotRow => ({
  id: `id-${date}`, clientId: 'c1', snapshotDate: date, sfRunFolderId: null, sfCrawlDate: null, ahrefsCrawlDate: null,
  gscExportDate: null, ahrefsHealthScore: null, crawlSettingsChanged: false, status, publishedAt: null, publishedBy: null,
  createdAt: new Date(0), updatedAt: new Date(0), ...over,
})
const metrics = (health: number | null, over: Partial<MetricsRow> = {}): MetricsRow => ({
  id: 'm', snapshotId: 's', sfIssueTypesIssue: 1, sfIssueTypesWarning: 0, sfIssueTypesOpportunity: 0,
  sfUrlsIssue: 0, sfUrlsWarning: 0, sfUrlsOpportunity: 0, ahrefsHealthScore: health, gscIndexed: null, gscNotIndexed: null,
  cwvMobilePoor: null, cwvMobileNi: null, cwvMobileGood: null, cwvDesktopPoor: null, cwvDesktopNi: null, cwvDesktopGood: null,
  ...over,
})
const run = (source: string, lastError: string | null = null): RunRow => ({
  id: `r-${source}`, snapshotId: 's', source, status: 'failed', attempts: 1, lastError, uploadedBy: null,
  startedAt: null, finishedAt: null, createdAt: new Date(0), updatedAt: new Date(0),
})

// Newest first, as the store returns them.
let all: SnapshotRow[]
let healthByDate: Record<string, number | null>
const NOW = new Date('2026-11-25T12:00:00Z')

beforeEach(() => {
  vi.clearAllMocks()
  h.issueMap = new Map()
  all = [snap('2026-11-01'), snap('2026-10-01'), snap('2026-09-01')]
  healthByDate = { '2026-11-01': 90, '2026-10-01': null, '2026-09-01': 80 }
  h.getClientBySlug.mockResolvedValue({ id: 'c1' })
  h.getOverrides.mockResolvedValue([])
  h.getCommentaryForViewPrefix.mockResolvedValue([])
  h.getSnapshots.mockImplementation(async (_c: string, o: { publishedOnly: boolean }) =>
    o.publishedOnly ? all.filter((s) => s.status === 'published') : all)
  h.getSnapshotBundle.mockImplementation(async (_c: string, id: string) => {
    const snapshot = all.find((s) => s.id === id)
    if (!snapshot) return null
    return { snapshot, runs: [run('sf', 'boom')], metrics: metrics(healthByDate[snapshot.snapshotDate] ?? null), issues: [] }
  })
})

describe('loadTechAuditView', () => {
  const thirty = () => Array.from({ length: 30 }, (_, i) => snap(new Date(Date.UTC(2026, 10, 30) - i * 86_400_000).toISOString().slice(0, 10)))

  test('series covers only the 24 most recent snapshots', async () => {
    all = thirty()
    const v = await loadTechAuditView('x', undefined, 'team', NOW)
    expect(v?.series.health).toHaveLength(24)
    expect(v?.series.health[23].date).toBe(all[0].snapshotDate)
    expect(v?.snapshots).toHaveLength(30)
  })

  test('bundles are read only for the window plus selected and previous', async () => {
    all = thirty()
    const v = await loadTechAuditView('x', all[27].snapshotDate, 'team', NOW)
    const ids = h.getSnapshotBundle.mock.calls.map((c: string[]) => c[1])
    expect(new Set(ids)).toEqual(new Set([...all.slice(0, 24), all[27], all[28]].map((s) => s.id)))
    expect(ids).toHaveLength(26)
    expect(v?.selected.snapshotDate).toBe(all[27].snapshotDate)
    expect(v?.previous?.snapshotDate).toBe(all[28].snapshotDate)
    expect(v?.metrics).not.toBeNull()
  })

  test('returns null for an unknown client or when a client viewer has nothing published', async () => {
    h.getClientBySlug.mockResolvedValueOnce(null)
    expect(await loadTechAuditView('nope', undefined, 'team', NOW)).toBeNull()
    all = [snap('2026-11-01', 'draft')]
    expect(await loadTechAuditView('x', undefined, 'client', NOW)).toBeNull()
  })

  test('client viewer requesting a draft date gets the latest published', async () => {
    all = [snap('2026-11-01', 'draft'), snap('2026-10-01'), snap('2026-09-01')]
    const v = await loadTechAuditView('x', '2026-11-01', 'client', NOW)
    expect(v?.selected.snapshotDate).toBe('2026-10-01')
    expect(v?.snapshots.map((s) => s.date)).toEqual(['2026-10-01', '2026-09-01'])
    expect(h.getSnapshots).toHaveBeenCalledWith('c1', { publishedOnly: true })
  })

  test('team viewer can select a draft by date', async () => {
    all = [snap('2026-11-01', 'draft'), snap('2026-10-01')]
    const v = await loadTechAuditView('x', '2026-11-01', 'team', NOW)
    expect(v?.selected.snapshotDate).toBe('2026-11-01')
    expect(v?.snapshots[0]).toEqual({ id: 'id-2026-11-01', date: '2026-11-01', status: 'draft' })
  })

  test('previous is the snapshot immediately before the selected one', async () => {
    const v = await loadTechAuditView('x', '2026-10-01', 'team', NOW)
    expect(v?.previous?.snapshotDate).toBe('2026-09-01')
    expect(v?.prevMetrics?.ahrefsHealthScore).toBe(80)
    const oldest = await loadTechAuditView('x', '2026-09-01', 'team', NOW)
    expect(oldest?.previous).toBeNull()
    expect(oldest?.prevMetrics).toBeNull()
  })

  test('team and client compare a published month against the same published month, skipping drafts', async () => {
    all = [snap('2026-11-01'), ...['2026-10-01', '2026-09-01', '2026-08-01', '2026-07-01', '2026-06-01'].map((d) => snap(d, 'draft'))]
    for (const viewer of ['team', 'client'] as const) {
      const v = await loadTechAuditView('x', '2026-11-01', viewer, NOW)
      expect(v?.previous, viewer).toBeNull()
      expect(v?.prevMetrics, viewer).toBeNull()
      expect(v?.series.health.map((p) => p.date), viewer).toEqual(['2026-11-01'])
    }
    all[1] = snap('2026-10-01') // Oct published
    for (const viewer of ['team', 'client'] as const) {
      const v = await loadTechAuditView('x', '2026-11-01', viewer, NOW)
      expect(v?.previous?.snapshotDate, viewer).toBe('2026-10-01')
      expect(v?.series.health.map((p) => p.date), viewer).toEqual(['2026-10-01', '2026-11-01'])
    }
  })

  test('a team draft previews against the latest published month, with only itself added to the series', async () => {
    all = [snap('2026-12-01', 'draft'), snap('2026-11-01', 'draft'), snap('2026-10-01'), snap('2026-09-01', 'draft'), snap('2026-08-01')]
    const v = await loadTechAuditView('x', '2026-11-01', 'team', NOW)
    expect(v?.previous?.snapshotDate).toBe('2026-10-01')
    expect(v?.series.health.map((p) => p.date)).toEqual(['2026-08-01', '2026-10-01', '2026-11-01'])
  })

  test('series keeps nulls as gaps, oldest to newest', async () => {
    const v = await loadTechAuditView('x', undefined, 'team', NOW)
    expect(v?.series.health).toEqual([
      { date: '2026-09-01', value: 80 }, { date: '2026-10-01', value: null }, { date: '2026-11-01', value: 90 },
    ])
    expect(v?.series.indexed.every((p) => p.value === null)).toBe(true)
  })

  test('staleSince is set when the newest snapshot is 36 days old and null at 30', async () => {
    all = [snap('2026-10-20')] // 36 days before 2026-11-25
    expect((await loadTechAuditView('x', undefined, 'team', NOW))?.staleSince).toBe('2026-10-20')
    all = [snap('2026-10-26')] // 30 days
    expect((await loadTechAuditView('x', undefined, 'team', NOW))?.staleSince).toBeNull()
  })

  test('staleSince is always null for client viewers', async () => {
    all = [snap('2026-10-01')]
    expect((await loadTechAuditView('x', undefined, 'client', NOW))?.staleSince).toBeNull()
  })

  test('client viewer runs omit lastError; team keeps it', async () => {
    const client = await loadTechAuditView('x', undefined, 'client', NOW)
    expect(client?.runs[0]).not.toHaveProperty('lastError')
    const team = await loadTechAuditView('x', undefined, 'team', NOW)
    expect(team?.runs[0].lastError).toBe('boom')
    expect(team?.runs[0]).toMatchObject({ source: 'sf', status: 'failed' })
  })

  test('client view has no staff or timestamp keys on snapshots or runs', async () => {
    all = [snap('2026-11-01', 'published', { publishedBy: 'a@b.c', publishedAt: new Date(1) }), snap('2026-10-01')]
    const v = await loadTechAuditView('x', undefined, 'client', NOW)
    for (const s of [v!.selected, v!.previous!]) {
      for (const k of ['publishedBy', 'publishedAt', 'createdAt', 'updatedAt', 'sfRunFolderId', 'clientId']) expect(s).not.toHaveProperty(k)
    }
    for (const k of ['uploadedBy', 'startedAt', 'finishedAt', 'createdAt', 'updatedAt', 'attempts', 'lastError', 'id', 'snapshotId']) {
      expect(v!.runs[0]).not.toHaveProperty(k)
    }
    expect(v!.runs[0]).toEqual({ source: 'sf', status: 'failed' })
    for (const m of [v!.metrics!, v!.prevMetrics!]) {
      for (const k of ['id', 'snapshotId', 'createdAt', 'updatedAt']) expect(m).not.toHaveProperty(k)
      expect(m).toHaveProperty('ahrefsHealthScore')
    }
    const team = await loadTechAuditView('x', undefined, 'team', NOW)
    expect(team!.selected.publishedBy).toBe('a@b.c')
    expect(team!.selected).not.toHaveProperty('createdAt')
  })

  test('exposes crawlSettingsChanged and an empty issues list', async () => {
    all = [snap('2026-11-01', 'published', { crawlSettingsChanged: true })]
    const v = await loadTechAuditView('x', undefined, 'team', NOW)
    expect(v?.crawlSettingsChanged).toBe(true)
    expect(v?.issues).toEqual([])
  })

  describe('issues', () => {
    const src = (nativeIssueName: string, urlCount: number) =>
      ({ id: nativeIssueName, snapshotId: 's', source: 'sf', nativeIssueName, nativeSeverity: 'error', urlCount, device: null })
    const override = (issueKey: string, over: Record<string, unknown>) =>
      ({ id: 'o', clientId: 'c1', issueKey, hidden: false, note: null, noteBy: null, noteAt: null, updatedBy: 'hider@avenuez.com', updatedAt: new Date('2026-11-09T00:00:00Z'), ...over })
    beforeEach(() => {
      h.getSnapshotBundle.mockImplementation(async (_c: string, id: string) => {
        const snapshot = all.find((s) => s.id === id)
        return snapshot ? { snapshot, runs: [], metrics: metrics(90), issues: [src('Big problem', 1000), src('Small problem', 3)] } : null
      })
    })

    test('client view never receives a hidden row even when it ranks #1', async () => {
      h.getOverrides.mockResolvedValue([override('sf:Big problem', { hidden: true })])
      const v = await loadTechAuditView('x', undefined, 'client', NOW)
      expect(v!.issues.map((i) => i.name)).toEqual(['Small problem'])
      const t = await loadTechAuditView('x', undefined, 'team', NOW)
      expect(t!.issues.map((i) => [i.name, i.hidden])).toEqual([['Big problem', true], ['Small problem', false]])
    })

    const ahrefsRow = (nativeIssueName: string, urlCount: number) =>
      ({ id: nativeIssueName, snapshotId: 's', source: 'ahrefs', nativeIssueName, nativeSeverity: 'error', urlCount, device: null })
    const sfRow = (nativeIssueName: string, urlCount: number) => src(nativeIssueName, urlCount)
    const withIssues = (rows: (ReturnType<typeof ahrefsRow> | ReturnType<typeof src>)[]) => h.getSnapshotBundle.mockImplementation(async (_c: string, id: string) => {
      const snapshot = all.find((s) => s.id === id)
      return snapshot ? { snapshot, runs: [], metrics: metrics(90), issues: rows } : null
    })

    test('a row hidden under its canonical key stays hidden when the page falls back to the built-in map', async () => {
      // Hidden while the Sheet mapped "302 redirect" to its canonical key; now the Sheet is down.
      h.getOverrides.mockResolvedValue([override('302-redirect', { hidden: true })])
      h.issueMap = new Map(ISSUE_MAP_FALLBACK.map((r) => [`${r.source}:${r.native}`, { key: r.key, name: r.name }]))
      withIssues([ahrefsRow('302 redirect', 500), ahrefsRow('Some other thing', 2)])
      const v = await loadTechAuditView('x', undefined, 'client', NOW)
      expect(v!.issues.map((i) => i.key)).toEqual(['ahrefs:Some other thing'])
    })

    test('a row hidden while unmapped stays hidden once the map gives it a canonical key', async () => {
      h.getOverrides.mockResolvedValue([override('ahrefs:X', { hidden: true, note: 'known' })])
      h.issueMap = new Map([['ahrefs:X', { key: 'x-key', name: 'X issue' }]])
      withIssues([ahrefsRow('X', 500), ahrefsRow('Y', 2)])
      const v = await loadTechAuditView('x', undefined, 'client', NOW)
      expect(v!.issues.map((i) => i.key)).toEqual(['ahrefs:Y'])
      const t = await loadTechAuditView('x', undefined, 'team', NOW)
      expect(t!.issues.find((i) => i.key === 'x-key')).toMatchObject({ hidden: true, note: 'known' })
    })

    test('a contributor row that is hidden hides the row; on a note-time tie the canonical note wins', async () => {
      h.getOverrides.mockResolvedValue([override('ahrefs:X', { hidden: true, note: 'old' }), override('x-key', { hidden: false, note: 'shown' })])
      h.issueMap = new Map([['ahrefs:X', { key: 'x-key', name: 'X issue' }]])
      withIssues([ahrefsRow('X', 500)])
      expect((await loadTechAuditView('x', undefined, 'client', NOW))!.issues).toEqual([])
      const t = await loadTechAuditView('x', undefined, 'team', NOW)
      expect(t!.issues[0]).toMatchObject({ hidden: true, note: 'shown' })
      expect((await rowOverrideKeys('c1', all[0].id, 'x-key'))!.overrideKey).toBe('x-key')
    })

    // Override rows written exactly as the store does: setOverride upserts one row (a note stamps author/time);
    // setHidden upserts hidden on every key and leaves notes alone.
    let rows: Record<string, unknown>[]
    // A note save also clears the notes under clearNoteKeys (never creating rows), as setOverride does.
    let clock = 0
    const setNote = (key: string, note: string | null, clearNoteKeys: string[] = []) => {
      const stamp = note === null ? { noteBy: null, noteAt: null } : { noteBy: 'w@avenuez.com', noteAt: new Date(Date.UTC(2026, 10, 10) + ++clock * 1000) }
      rows = rows.map((r) => (r.issueKey !== key && clearNoteKeys.includes(r.issueKey as string) && r.note ? { ...r, note: null, noteBy: null, noteAt: null } : r))
      rows = rows.some((r) => r.issueKey === key)
        ? rows.map((r) => (r.issueKey === key ? { ...r, note, ...stamp } : r))
        : [...rows, override(key, { note, ...stamp })]
    }
    const setHiddenKeys = (keys: string[], hidden: boolean) => {
      for (const key of new Set(keys)) {
        rows = rows.some((r) => r.issueKey === key)
          ? rows.map((r) => (r.issueKey === key ? { ...r, hidden } : r))
          : [...rows, override(key, { hidden })]
      }
    }
    const teamRow = async (key: string, date?: string) => (await loadTechAuditView('x', date, 'team', NOW))!.issues.find((i) => i.key === key)!
    const clientKeys = async (date?: string) => (await loadTechAuditView('x', date, 'client', NOW))!.issues.map((i) => i.key)
    // The keys the staff actions write: built on the server for the row in the selected (or given) snapshot.
    const keysOf = async (key: string, date?: string) =>
      (await rowOverrideKeys('c1', (date ? all.find((s) => s.snapshotDate === date)! : all[0]).id, key))!
    const hideViaControls = async (key: string, hidden = true, date?: string) => setHiddenKeys((await keysOf(key, date)).hideKeys, hidden)
    const withIssuesByDate = (byDate: Record<string, ReturnType<typeof src>[]>) => h.getSnapshotBundle.mockImplementation(async (_c: string, id: string) => {
      const snapshot = all.find((s) => s.id === id)
      return snapshot ? { snapshot, runs: [], metrics: metrics(90), issues: byDate[snapshot.snapshotDate] ?? [] } : null
    })
    const noteViaControls = async (key: string, note: string | null) => {
      const { overrideKey, hideKeys } = await keysOf(key)
      setNote(overrideKey, note, hideKeys.filter((x) => x !== overrideKey))
    }
    const FOO = new Map([['sf:Foo', { key: 'foo', name: 'Foo issue' }]])
    beforeEach(() => {
      rows = []
      h.getOverrides.mockImplementation(async () => rows)
    })

    test('rowOverrideKeys builds a row\'s keys on the server; neither view carries them', async () => {
      rows = [override('sf:Foo', { hidden: true })]
      h.issueMap = FOO
      withIssues([sfRow('Foo', 500), sfRow('Bar', 2)])
      expect(await teamRow('foo')).toMatchObject({ hidden: true })
      expect(await keysOf('foo')).toEqual({ overrideKey: 'foo', hideKeys: ['foo', 'sf:Foo'] })
      expect(h.getSnapshotBundle).toHaveBeenLastCalledWith('c1', all[0].id)
      expect(await clientKeys()).toEqual(['sf:Bar'])
      for (const viewer of ['team', 'client'] as const) {
        expect(JSON.stringify(await loadTechAuditView('x', undefined, viewer, NOW)), viewer).not.toMatch(/overrideKey|hideKeys/)
      }
    })

    test('rowOverrideKeys: with no override the overrideKey is the row key; an unknown row or snapshot is null', async () => {
      h.issueMap = FOO
      withIssues([sfRow('Foo', 500), sfRow('Bar', 2)])
      expect((await keysOf('foo')).overrideKey).toBe('foo')
      expect((await keysOf('sf:Bar')).overrideKey).toBe('sf:Bar')
      expect(await rowOverrideKeys('c1', all[0].id, 'sf:Foo')).toBeNull() // a contributor key, not the row key
      expect(await rowOverrideKeys('c1', all[0].id, 'nope')).toBeNull()
      expect(await rowOverrideKeys('c1', 'id-unknown', 'foo')).toBeNull()
    })

    test('hide unmapped, map, add a note: still hidden', async () => {
      withIssues([sfRow('Foo', 500)])
      await hideViaControls('sf:Foo')
      h.issueMap = FOO
      await noteViaControls('foo', 'looking into it')
      expect(await clientKeys()).toEqual([])
      expect((await teamRow('foo'))).toMatchObject({ hidden: true, note: 'looking into it' })
    })

    test('(a) hide while mapped, then the mapping is removed or changed: still hidden', async () => {
      withIssues([sfRow('Foo', 500), sfRow('Bar', 2)])
      h.issueMap = FOO
      await hideViaControls('foo')
      h.issueMap = new Map()
      expect(await clientKeys()).toEqual(['sf:Bar'])
      h.issueMap = new Map([['sf:Foo', { key: 'bar', name: 'Bar issue' }]])
      expect(await clientKeys()).toEqual(['sf:Bar'])
    })

    test('(b) note while mapped, then unmap + hide, then remap: still hidden', async () => {
      withIssues([sfRow('Foo', 500)])
      h.issueMap = FOO
      await noteViaControls('foo', 'n')
      h.issueMap = new Map()
      await hideViaControls('sf:Foo')
      h.issueMap = FOO
      expect(await clientKeys()).toEqual([])
      expect(await teamRow('foo')).toMatchObject({ hidden: true, note: 'n' })
      expect((await keysOf('foo')).overrideKey).toBe('foo')
    })

    test('(c) two contributors, only one hidden: hidden', async () => {
      rows = [override('ahrefs:X', { hidden: false, note: 'n' }), override('sf:Y', { hidden: true })]
      h.issueMap = new Map([['ahrefs:X', { key: 'foo', name: 'Foo' }], ['sf:Y', { key: 'foo', name: 'Foo' }]])
      withIssues([ahrefsRow('X', 5), sfRow('Y', 9)])
      expect(await clientKeys()).toEqual([])
      expect(await teamRow('foo')).toMatchObject({ hidden: true, note: 'n' })
      expect((await keysOf('foo')).overrideKey).toBe('ahrefs:X')
    })

    test('a note saved under sf:Foo survives a Hide on the mapped row', async () => {
      rows = [override('sf:Foo', { note: 'keep me', noteBy: 'w@avenuez.com' })]
      h.issueMap = FOO
      withIssues([sfRow('Foo', 500)])
      expect(await teamRow('foo')).toMatchObject({ note: 'keep me' })
      expect((await keysOf('foo')).overrideKey).toBe('sf:Foo')
      await hideViaControls('foo')
      expect(await teamRow('foo')).toMatchObject({ hidden: true, note: 'keep me' })
      expect(await clientKeys()).toEqual([])
    })

    test('Unhide clears every key and the client sees the row again', async () => {
      withIssues([sfRow('Foo', 500)])
      h.issueMap = FOO
      await hideViaControls('foo')
      expect(await clientKeys()).toEqual([])
      await hideViaControls('foo', false)
      expect(rows.every((r) => !r.hidden)).toBe(true)
      expect(await clientKeys()).toEqual(['foo'])
    })

    test('no key belongs to the hideKeys of two rows; hiding one row never touches another', async () => {
      // X -> foo, "X (not indexable)" -> bar (split variants); an unmapped pair; an overlapping 404/4XX pair.
      h.issueMap = new Map([
        ['ahrefs:X', { key: 'foo', name: 'Foo' }],
        ['ahrefs:X (not indexable)', { key: 'bar', name: 'Bar' }],
        ['ahrefs:404 page', { key: 'example-issue', name: 'Example' }],
        ['ahrefs:4XX page', { key: 'example-issue', name: 'Example' }],
        ['sf:Foo elsewhere', { key: 'foo', name: 'Foo' }],
        ['gsc_cwv:LCP', { key: 'bar', name: 'Bar' }],
      ])
      rows = [
        override('ahrefs:X (mobile)', {}), override('gsc_cwv:LCP (desktop)', {}), override('ahrefs:Orphan (not indexable)', {}),
        override('example-issue', {}), override('gone-key', {}),
      ]
      withIssues([
        ahrefsRow('X', 30), ahrefsRow('X (not indexable)', 20), ahrefsRow('Orphan', 9), ahrefsRow('Orphan (not indexable)', 4),
        ahrefsRow('404 page', 7), ahrefsRow('4XX page', 7),
      ])
      const issues = (await loadTechAuditView('x', undefined, 'team', NOW))!.issues
      expect(issues.map((i) => i.key).sort()).toEqual(['ahrefs:Orphan', 'bar', 'example-issue', 'foo'])
      const hideKeysOf = new Map(await Promise.all(issues.map(async (i) => [i.key, (await keysOf(i.key)).hideKeys] as const)))
      const every = [...hideKeysOf.values()].flat()
      expect(new Set(every).size).toBe(every.length)
      expect(hideKeysOf.get('foo')).toEqual(expect.arrayContaining(['sf:Foo elsewhere', 'ahrefs:X (mobile)']))
      expect(hideKeysOf.get('bar')).toEqual(expect.arrayContaining(['gsc_cwv:LCP', 'gsc_cwv:LCP (desktop)']))
      expect(hideKeysOf.get('ahrefs:Orphan')).toEqual(expect.arrayContaining(['ahrefs:Orphan (not indexable)']))
      expect(every).not.toContain('gone-key')

      await hideViaControls('foo')
      await hideViaControls('bar', false)
      expect(await clientKeys()).not.toContain('foo')
      expect(await clientKeys()).toContain('bar')
      await hideViaControls('foo', false)
      await hideViaControls('bar')
      expect(await clientKeys()).toContain('foo')
      expect(await clientKeys()).not.toContain('bar')
    })

    test('Unhide in a month missing one tool clears the hide for every month (Ahrefs A + SF S -> k)', async () => {
      all = [snap('2026-12-01'), snap('2026-11-01'), snap('2026-10-01')]
      h.issueMap = new Map([['ahrefs:A', { key: 'k', name: 'K' }], ['sf:S', { key: 'k', name: 'K' }]])
      const both = [ahrefsRow('A', 50), sfRow('S', 40)]
      withIssuesByDate({ '2026-10-01': both, '2026-11-01': [sfRow('S', 40)], '2026-12-01': both })
      await hideViaControls('k', true, '2026-10-01')
      expect((await teamRow('k', '2026-11-01')).hidden).toBe(true)
      await hideViaControls('k', false, '2026-11-01')
      for (const date of ['2026-10-01', '2026-11-01', '2026-12-01']) {
        expect((await teamRow('k', date)).hidden, date).toBe(false)
        expect(await clientKeys(date), date).toEqual(['k'])
      }
    })

    test('a hide survives a key rename plus a change of reporting tool', async () => {
      all = [snap('2026-11-01'), snap('2026-10-01')]
      h.issueMap = new Map([['ahrefs:A', { key: 'k1', name: 'K' }], ['sf:S', { key: 'k1', name: 'K' }]])
      withIssuesByDate({ '2026-10-01': [sfRow('S', 40)], '2026-11-01': [ahrefsRow('A', 50)] })
      await hideViaControls('k1', true, '2026-10-01')
      expect(await clientKeys('2026-11-01')).toEqual([])
      h.issueMap = new Map([['ahrefs:A', { key: 'k2', name: 'K' }], ['sf:S', { key: 'k2', name: 'K' }]])
      expect(await clientKeys('2026-11-01')).toEqual([])
      expect(await clientKeys('2026-10-01')).toEqual([])
      expect((await teamRow('k2', '2026-11-01')).hidden).toBe(true)
    })

    test('stored not-indexable and device-suffixed keys belong to the mapped row; Unhide clears them', async () => {
      rows = [override('ahrefs:A (not indexable)', { hidden: true }), override('gsc_cwv:LCP (mobile)', { hidden: true })]
      h.issueMap = new Map([['ahrefs:A', { key: 'k', name: 'K' }], ['gsc_cwv:LCP', { key: 'k', name: 'K' }]])
      withIssues([ahrefsRow('A', 5)])
      expect((await teamRow('k')).hidden).toBe(true)
      expect((await keysOf('k')).hideKeys).toEqual(expect.arrayContaining(['k', 'ahrefs:A', 'gsc_cwv:LCP', 'ahrefs:A (not indexable)', 'gsc_cwv:LCP (mobile)']))
      await hideViaControls('k', false)
      expect(rows.every((r) => !r.hidden)).toBe(true)
      expect(await clientKeys()).toEqual(['k'])
    })

    test('an unmapped row owns its stored key; a canonical key renamed away hides nothing', async () => {
      rows = [override('sf:Foo', { hidden: true }), override('old-key', { hidden: true })]
      h.issueMap = new Map([['sf:Bar', { key: 'new-key', name: 'Bar' }]])
      withIssues([sfRow('Foo', 5), sfRow('Bar', 3)])
      expect(await clientKeys()).toEqual(['new-key'])
      expect(await teamRow('sf:Foo')).toMatchObject({ hidden: true })
      expect((await keysOf('sf:Foo')).hideKeys).toEqual(['sf:Foo'])
      expect(await teamRow('new-key')).toMatchObject({ hidden: false })
      expect((await keysOf('new-key')).hideKeys).toEqual(['new-key', 'sf:Bar'])
    })

    test('the newest note wins, by note time then row time', async () => {
      h.issueMap = new Map([['sf:S', { key: 'k', name: 'K' }]])
      withIssues([sfRow('S', 5)])
      rows = [override('k', { note: 'old', noteAt: new Date('2026-11-01T00:00:00Z') }), override('sf:S', { note: 'new', noteAt: new Date('2026-11-05T00:00:00Z') })]
      expect(await teamRow('k')).toMatchObject({ note: 'new' })
      expect((await keysOf('k')).overrideKey).toBe('sf:S')
      const at = new Date('2026-11-01T00:00:00Z')
      rows = [override('k', { note: 'a', noteAt: at, updatedAt: new Date('2026-11-01T00:00:00Z') }), override('sf:S', { note: 'b', noteAt: at, updatedAt: new Date('2026-11-02T00:00:00Z') })]
      expect(await teamRow('k')).toMatchObject({ note: 'b' })
      expect((await keysOf('k')).overrideKey).toBe('sf:S')
    })

    test('clearing the note in effect never brings back a note from a merged row', async () => {
      withIssues([ahrefsRow('A', 50), sfRow('S', 40)])
      await noteViaControls('ahrefs:A', 'ahrefs note')
      await noteViaControls('sf:S', 'sf note')
      h.issueMap = new Map([['ahrefs:A', { key: 'k', name: 'K' }], ['sf:S', { key: 'k', name: 'K' }]])
      const clientNotes = async () => (await loadTechAuditView('x', undefined, 'client', NOW))!.issues.map((i) => [i.key, i.note])
      expect(await clientNotes()).toEqual([['k', 'sf note']])
      await noteViaControls('k', null)
      expect(await clientNotes()).toEqual([['k', null]])
      expect(rows.every((r) => r.note === null)).toBe(true)
    })

    test('an Ahrefs not-indexable-only row hidden unmapped stays hidden once the pair shares a key', async () => {
      withIssues([ahrefsRow('Z (not indexable)', 4)])
      await hideViaControls('ahrefs:Z')
      withIssues([ahrefsRow('Z', 10), ahrefsRow('Z (not indexable)', 4)])
      expect(await clientKeys()).toEqual([])
    })

    test('client props carry no noteBy/noteAt; team keeps them', async () => {
      h.getOverrides.mockResolvedValue([override('sf:Small problem', { note: 'checking', noteBy: 'strategist@avenuez.com', noteAt: new Date('2026-11-02T00:00:00Z') })])
      const v = await loadTechAuditView('x', undefined, 'client', NOW)
      const row = v!.issues.find((i) => i.name === 'Small problem')!
      expect(row.note).toBe('checking')
      expect(row).not.toHaveProperty('noteBy')
      expect(row).not.toHaveProperty('noteAt')
      const t = await loadTechAuditView('x', undefined, 'team', NOW)
      expect(t!.issues.find((i) => i.name === 'Small problem')).toMatchObject({ noteBy: 'strategist@avenuez.com', noteAt: '2026-11-02T00:00:00.000Z' })
    })
  })
})

describe('loadTechAuditView commentary state', () => {
  const TAB = 'peec-ai:technical-audit'
  const BOXES = [TAB, `${TAB}:section:health`, `${TAB}:section:change`, `${TAB}:section:issues`, `${TAB}:recommendations`]
  const entry = (status: 'draft' | 'approved', over: Record<string, unknown> = {}) => ({
    id: 'e', viewKey: TAB, bodyHtml: '<p>x</p>', periodStart: '2026-11-01', periodEnd: '2026-11-01',
    status, updatedBy: 'a@avenuez.com', updatedAt: '2026-11-02', approvedBy: null, approvedAt: null, deletedAt: null, deletedBy: null, ...over,
  })
  const viewOf = (viewer: 'team' | 'client' = 'team') => loadTechAuditView('x', '2026-11-01', viewer, NOW)
  const commentaryOf = async (rows: unknown[]) => {
    h.getCommentaryForViewPrefix.mockResolvedValue(rows)
    return (await viewOf())?.commentary
  }

  test('all five boxes are read in one query', async () => {
    expect(await commentaryOf([])).toEqual({ insights: 'none', waitingDrafts: 0 })
    expect(h.getCommentaryForViewPrefix.mock.calls).toEqual([['c1', TAB]])
  })

  test('a draft in each of the five boxes counts; only the Insights one says where Insights stands', async () => {
    expect(await commentaryOf(BOXES.map((viewKey) => entry('draft', { viewKey })))).toEqual({ insights: 'draft', waitingDrafts: 5 })
    for (const viewKey of BOXES.slice(1)) {
      expect(await commentaryOf([entry('draft', { viewKey })]), viewKey).toEqual({ insights: 'none', waitingDrafts: 1 })
    }
  })

  test('an approved entry in another box never makes Insights approved', async () => {
    for (const viewKey of BOXES.slice(1)) {
      expect(await commentaryOf([entry('approved', { viewKey })]), viewKey).toEqual({ insights: 'none', waitingDrafts: 0 })
    }
  })

  test('an approved Insights entry stays approved beside a draft, which still counts', async () => {
    expect(await commentaryOf([entry('draft'), entry('approved')])).toEqual({ insights: 'approved', waitingDrafts: 1 })
  })

  test('another snapshot, a longer range and deleted entries are left out', async () => {
    const other = [{ periodStart: '2026-10-01', periodEnd: '2026-10-01' }, { periodEnd: '2026-11-30' }, { periodStart: '2026-10-01' }, { deletedAt: '2026-11-03' }]
    expect(await commentaryOf(other.flatMap((over) => [entry('draft', over), entry('approved', over)]))).toEqual({ insights: 'none', waitingDrafts: 0 })
  })

  test('edge 8: a client viewer causes no read and gets no state', async () => {
    h.getCommentaryForViewPrefix.mockResolvedValue([entry('draft')])
    const view = await viewOf('client')
    expect(view).not.toBeNull()
    expect(view).not.toHaveProperty('commentary')
    expect(h.getCommentaryForViewPrefix).not.toHaveBeenCalled()
  })

  test.each([['an Error', new TypeError('secret detail'), 'TypeError'], ['anything else', 'secret detail', 'unknown']])(
    'edges 1 and 2: the read throws %s: the view still loads, with no state and one log line', async (_name, thrown, name) => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      h.getCommentaryForViewPrefix.mockRejectedValue(thrown)
      const view = await viewOf()
      expect(view!.selected.snapshotDate).toBe('2026-11-01')
      expect(view!.commentary).toBeUndefined()
      expect(error.mock.calls).toEqual([[`[aeo] checklist commentary read failed slug=x tab=${TAB} error=${name}`]])
      error.mockRestore()
    })
})
