import { describe, expect, it } from 'vitest'
import { buildChecklist, publishWarnings } from './checklist'

const NOTHING = { insights: 'none' as const, waitingDrafts: 0 }
const base = { commentary: NOTHING, status: 'draft' as const, snapshotDate: '2026-11-01', gscExportDate: null }

describe('buildChecklist', () => {
  it('marks missing GSC uploads as todo and failed Ahrefs as problem with its reason', () => {
    const items = buildChecklist({
      ...base,
      runs: [
        { source: 'sf', status: 'complete' },
        { source: 'ahrefs', status: 'failed', lastError: 'Ahrefs project not found' },
      ],
    })
    expect(items.find((i) => i.key === 'sf')?.state).toBe('done')
    const ahrefs = items.find((i) => i.key === 'ahrefs')
    expect(ahrefs).toMatchObject({ state: 'problem', detail: 'Ahrefs project not found' })
    const indexing = items.find((i) => i.key === 'gsc_indexing')
    expect(indexing).toMatchObject({
      label: 'Upload GSC Page indexing', state: 'todo',
      detail: 'Search Console → Indexing → Pages → All known pages → Export → Download Excel; upload the .xlsx',
    })
    expect(items.find((i) => i.key === 'gsc_cwv_mobile')?.label).toBe('Upload GSC Core Web Vitals — mobile')
    expect(items.map((i) => i.key).slice(-2)).toEqual(['review', 'commentary'])
  })

  it('shows a missing Screaming Frog or Ahrefs run\'s reason as its detail', () => {
    const items = buildChecklist({
      ...base,
      runs: [
        { source: 'sf', status: 'missing', lastError: 'Issues Overview not in this crawl’s export' },
        { source: 'ahrefs', status: 'missing', lastError: 'No completed Ahrefs crawl within 7 days before 2026-11-01' },
      ],
    })
    expect(items.find((i) => i.key === 'sf')).toMatchObject({ state: 'todo', detail: 'Issues Overview not in this crawl’s export' })
    expect(items.find((i) => i.key === 'ahrefs')).toMatchObject({ state: 'todo', detail: 'No completed Ahrefs crawl within 7 days before 2026-11-01' })
  })

  it('omits the Commentary item when the brand has not opted into commentary', () => {
    const items = buildChecklist({ ...base, runs: [], commentaryEnabled: false })
    expect(items.map((i) => i.key)).not.toContain('commentary')
    expect(items.map((i) => i.key).at(-1)).toBe('review')
    expect(buildChecklist({ ...base, runs: [], commentaryEnabled: true }).map((i) => i.key)).toContain('commentary')
  })

  it('tracks the review state', () => {
    const review = (status: 'draft' | 'published') => buildChecklist({ ...base, runs: [], status }).find((i) => i.key === 'review')?.state
    expect([review('draft'), review('published')]).toEqual(['todo', 'done'])
  })

  // Done: Insights approved and no draft left in any of the snapshot's boxes (spec 2026-12-10 section 6.3).
  it.each([
    ['approved', 0, 'done', undefined],
    ['approved', 1, 'todo', '1 draft not approved yet'],
    ['approved', 2, 'todo', '2 drafts not approved yet'],
    ['draft', 1, 'todo', '1 draft not approved yet'],
    ['none', 2, 'todo', '2 drafts not approved yet'],
    ['none', 0, 'todo', undefined],
  ] as const)('Commentary: insights %s with %i drafts waiting is %s', (insights, waitingDrafts, state, detail) => {
    const item = buildChecklist({ ...base, runs: [], commentary: { insights, waitingDrafts } }).find((i) => i.key === 'commentary')
    expect(item).toEqual({ key: 'commentary', label: 'Commentary', state, ...(detail ? { detail } : {}) })
  })

  it('edge 3: a commentary read that failed is never done, and never reads as nothing written', () => {
    const items = buildChecklist({ ...base, runs: [], commentary: undefined })
    expect(items.find((i) => i.key === 'commentary')).toEqual({
      key: 'commentary', label: 'Commentary', state: 'todo', detail: 'Could not read the commentary. Reload to check.',
    })
    expect(buildChecklist({ ...base, runs: [], commentary: undefined, commentaryEnabled: false }).map((i) => i.key)).not.toContain('commentary')
  })
})

describe('publishWarnings', () => {
  it('lists each missing GSC slot', () => {
    const items = buildChecklist({ ...base, runs: [{ source: 'gsc_indexing', status: 'complete' }] })
    expect(publishWarnings(items)).toEqual([
      'GSC Core Web Vitals — mobile is missing',
      'GSC Core Web Vitals — desktop is missing',
    ])
  })
  it('is empty when every slot is in', () => {
    const runs = (['gsc_indexing', 'gsc_cwv_mobile', 'gsc_cwv_desktop'] as const).map((source) => ({ source, status: 'complete' as const }))
    expect(publishWarnings(buildChecklist({ ...base, runs }))).toEqual([])
  })
  it('says nothing about the commentary: waiting drafts or a failed read never hold up publishing', () => {
    const runs = (['gsc_indexing', 'gsc_cwv_mobile', 'gsc_cwv_desktop'] as const).map((source) => ({ source, status: 'complete' as const }))
    for (const commentary of [{ insights: 'draft' as const, waitingDrafts: 3 }, undefined]) {
      expect(publishWarnings(buildChecklist({ ...base, runs, commentary }))).toEqual([])
    }
  })
})

describe('GSC export date check', () => {
  const indexing = [{ source: 'gsc_indexing' as const, status: 'complete' as const }]
  const dateItem = (over: { runs?: typeof indexing; gscExportDate: string | null }) =>
    buildChecklist({ ...base, runs: indexing, ...over }).find((i) => i.key === 'gsc_date')

  it('accepts an export within 7 days of the snapshot either way', () => {
    expect(dateItem({ gscExportDate: '2026-10-25' })).toBeUndefined()
    expect(dateItem({ gscExportDate: '2026-11-08' })).toBeUndefined()
  })

  it('flags an export 8 days before or after, after the GSC items', () => {
    expect(dateItem({ gscExportDate: '2026-10-24' })).toEqual({
      key: 'gsc_date', label: 'GSC export date', state: 'problem',
      detail: 'Exported Oct 24, 2026, 8 days before the crawl (Nov 1, 2026). Check it is this month\'s export.',
    })
    expect(dateItem({ gscExportDate: '2026-11-09' })?.detail)
      .toBe('Exported Nov 9, 2026, 8 days after the crawl (Nov 1, 2026). Check it is this month\'s export.')
    const keys = buildChecklist({ ...base, runs: indexing, gscExportDate: '2026-11-09' }).map((i) => i.key)
    expect(keys.indexOf('gsc_date')).toBe(keys.indexOf('gsc_cwv_desktop') + 1)
  })

  it('is left out with no complete GSC slot or no export date', () => {
    expect(dateItem({ runs: [], gscExportDate: '2026-09-01' })).toBeUndefined()
    expect(dateItem({ runs: [{ source: 'gsc_indexing', status: 'failed' }] as never, gscExportDate: '2026-09-01' })).toBeUndefined()
    expect(dateItem({ gscExportDate: null })).toBeUndefined()
  })

  it('is included in the publish warnings', () => {
    const items = buildChecklist({ ...base, runs: indexing, gscExportDate: '2026-09-01' })
    expect(publishWarnings(items)).toEqual([
      'GSC Core Web Vitals — mobile is missing',
      'GSC Core Web Vitals — desktop is missing',
      'Exported Sep 1, 2026, 61 days before the crawl (Nov 1, 2026). Check it is this month\'s export.',
    ])
  })
})
