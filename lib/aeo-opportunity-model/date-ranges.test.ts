// @vitest-environment node
// The date range chosen for each source is exactly what is requested, stored and shown, with nothing outside it.
// Vendor rules these pins rest on were probed read-only on 2026-12-14 (docs/findings/2026-12-14-aeo-vendor-date-bounds.md):
// Peec's end_date is inclusive and no day outside the range comes back; Profound's Month row counts only the days of
// that month (crossing weeks are prorated) and is returned only when the window covers the whole month.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PeecClient } from '../aeo-outbound/peec'
import { liveReportSource } from './evidence'
import { loadEvidence, type LoadDeps } from './load'
import type { VolumeStore } from './profound-volume-store'
import { scopeSchema, type Match } from './setup'
import type { PitchSetup } from './setup-store'
import { readMappedDemand } from './vendors/demand'
import { readPeecPitch, readPeecVisibility } from './vendors/peec'
import { profoundMonthWindow, profoundSettingsKey, readProfoundVolume } from './vendors/profound'

const START = '2026-09-01'
const END = '2026-09-02'
const MONTH = '2026-10'
const ENGINE = { id: 'engine-a', description: 'Example engine' }
const OWN = { id: 'owned', name: 'Example', is_own: true, domains: [] }
const RIVAL = { id: 'rival', name: 'Rival', is_own: false, domains: [] }
const MATCH: Match = { promptId: 'p-seen', profoundTerm: 'example term', ahrefsKeyword: null, status: 'checked', checkedBy: null }
const SETUP: PitchSetup = {
  projectId: 'pitch', scope: { startDate: START, endDate: END, channelIds: [ENGINE.id], profoundMonth: MONTH },
  matches: [MATCH], revision: 4, updatedBy: 'staff', updatedAt: '2026-12-01T00:00:00.000Z',
}
const prompt = (id: string, extra = {}) => ({
  id, messages: [{ content: 'Synthetic prompt' }], topic: null, user_location: { country: 'US' }, is_archived: false, ...extra,
})
const seen = (brandId: string) => ({ brand: { id: brandId }, prompt: { id: 'p-seen' }, visibility: 0.5, visibility_count: 1, visibility_total: 2 })

/** Peec answers every page after the first with no rows, and records every request. */
function peecFetch() {
  return vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input))
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
    if (Number(body?.offset ?? url.searchParams.get('offset'))) return Response.json({ data: [] })
    switch (url.pathname.split('/').at(-1)) {
      case 'projects': return Response.json({ data: [{ id: 'pitch', name: 'Example Pitch', country_code: 'US', status: 'PITCH_ENDED' }] })
      case 'brands':
        if (!body) return Response.json({ data: [OWN, RIVAL] })
        return Response.json({ data: [seen(body.having[0].values[0])] })
      case 'model-channels': return Response.json({ data: [ENGINE] })
      case 'topics': return Response.json({ data: [] })
      case 'prompts': return Response.json({
        data: url.searchParams.get('is_archived') === 'true' ? [] : [
          prompt('p-seen'),
          // Not observed: kept only when it existed by the end date, which counts as inside the range.
          prompt('p-on-end', { created_at: END }),
          prompt('p-after', { created_at: '2026-09-03' }),
          prompt('p-undated'),
        ],
      })
      default: throw new Error('Unexpected Peec request')
    }
  })
}

/** Profound's rows for the October window, plus rows outside it that the adapter must never read. */
function profoundFetch() {
  const row = (frequency: string, date: string, volume: number) => ({ country_code: 'USA', platform: 'chatgpt.com', matching_type: 'phrase_match', frequency, date, volume })
  const data = [
    row('Month', '2026-09-01', 1),
    row('Week - Monday Start', '2026-09-28', 70),
    row('Month', MONTH + '-01', 300),
    row('Week - Monday Start', '2026-10-26', 80),
    row('Month', '2026-11-01', 5),
  ]
  return vi.fn<typeof fetch>(async () => Response.json({ info: { total_rows: data.length, truncated: false }, data }))
}

const bodies = (fetcher: ReturnType<typeof vi.fn<typeof fetch>>, method: string) => fetcher.mock.calls
  .filter(([, init]) => init?.method === method).map(([input, init]) => ({ url: new URL(String(input)), body: init?.body ? JSON.parse(String(init.body)) : null }))

function deps(peec: ReturnType<typeof peecFetch>, profound: ReturnType<typeof profoundFetch>, store: VolumeStore): LoadDeps {
  const clients = {
    profound: (lookup: Parameters<typeof readProfoundVolume>[0]) => readProfoundVolume(lookup, { key: 'test-key', fetcher: profound }),
    ahrefs: vi.fn(async () => { throw new Error('Ahrefs is not needed') }),
    store,
  }
  return {
    readSetup: vi.fn(async () => SETUP),
    peec: () => new PeecClient('test-key', { fetch: peec, sleep: async () => {} }),
    readPeecPitch,
    readPeecVisibility,
    readMappedDemand: ((kept, scope, _clients, opts) => readMappedDemand(kept, scope, clients as never, opts)) as LoadDeps['readMappedDemand'],
    now: () => Date.now(),
    log: () => {},
  }
}

afterEach(() => { vi.useRealTimers() })

describe('one load, from the saved scope to the vendors and back', () => {
  it('asks each vendor for exactly the saved range, keeps nothing outside it, and records and prints that range', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-14T15:00:00Z'))
    const peec = peecFetch()
    const profound = profoundFetch()
    const store: VolumeStore = { readKept: vi.fn(async () => new Map()), keep: vi.fn(async () => {}) }

    const result = await loadEvidence({ projectId: 'pitch', revision: 4, market: 'US' }, deps(peec, profound, store))
    expect(result.ok).toBe(true)
    if (!result.ok) return

    // Peec: every report page, own and competitor, carries the saved start and end, and nothing else is dated.
    const reports = bodies(peec, 'POST')
    expect(reports.length).toBe(4)
    for (const { body } of reports) expect([body.start_date, body.end_date]).toEqual([START, END])
    for (const { url } of bodies(peec, 'GET')) {
      expect([...url.searchParams.keys()].filter((key) => /date/.test(key))).toEqual([])
    }
    // A prompt created after the end date is left out. One created on it is in: the end date is inclusive.
    expect(result.evidence.rows.map((row) => row.promptId)).toEqual(['p-seen', 'p-on-end', 'p-undated'])

    // Profound: the month's window, from the Monday of the week holding the 1st to the month's last day, and only the
    // Month row for that month is read: the September and November Month rows and the week rows are dropped.
    expect(bodies(profound, 'POST').map(({ body }) => [body.keyword, body.start_date, body.end_date]))
      .toEqual([['example term', '2026-09-28', '2026-10-31']])
    expect(result.evidence.rows.find((row) => row.promptId === 'p-seen')?.profoundVolume).toBe(300)
    // The kept-volume store is read and written under that one month, never a neighbour's.
    expect(store.readKept).toHaveBeenCalledWith(['example term'], MONTH, profoundSettingsKey('US'))
    expect(store.keep).toHaveBeenCalledWith(expect.objectContaining({ month: MONTH, keywordKey: 'example term', volume: 300 }))

    // The evidence records the range that was asked for, and the page prints those same days in every time zone.
    expect(result.evidence.peec).toMatchObject({ startDate: START, endDate: END })
    expect(result.evidence.profound.month).toBe(MONTH)
    const realTz = process.env.TZ
    try {
      for (const tz of ['America/New_York', 'America/Los_Angeles', 'Pacific/Kiritimati', 'UTC']) {
        process.env.TZ = tz
        expect(liveReportSource(result.evidence).sourcePeriods.slice(0, 2).map((period) => period.date))
          .toEqual(['September 1, 2026 to September 2, 2026', 'October 2026'])
      }
    } finally {
      if (realTz === undefined) delete process.env.TZ
      else process.env.TZ = realTz
    }
  })

  it('refuses a reversed or impossible Peec range before any report is asked for', async () => {
    const peec = peecFetch()
    const client = new PeecClient('test-key', { fetch: peec, sleep: async () => {} })
    const pitch = await readPeecPitch(client, 'pitch')
    peec.mockClear()
    for (const [startDate, endDate] of [[END, START], ['2026-02-30', '2026-03-01'], ['2026-9-1', END], [START, '']]) {
      await expect(readPeecVisibility(client, pitch, { startDate, endDate, channelIds: [ENGINE.id] })).rejects.toMatchObject({ code: 'invalid_scope' })
    }
    expect(peec).not.toHaveBeenCalled()
  })
})

describe('the Profound month window', () => {
  // Measured 2026-12-14: a window starting on the 1st drops the days of the crossing week that fall in the month, and a
  // window ending before the month's last day gets no Month row at all. So these exact bounds are the month, no more.
  it.each([
    ['2026-10', '2026-09-28', '2026-10-31', 'the 1st on a Thursday'],
    ['2026-06', '2026-06-01', '2026-06-30', 'the 1st on a Monday'],
    ['2026-11', '2026-10-26', '2026-11-30', 'the 1st on a Sunday'],
    ['2027-01', '2026-12-28', '2027-01-31', 'the week crossing the year'],
    ['2026-02', '2026-01-26', '2026-02-28', 'February'],
    ['2028-02', '2028-01-31', '2028-02-29', 'a leap February'],
  ])('%s asks from %s to %s (%s)', (month, startDate, endDate) => {
    expect(profoundMonthWindow(month, new Date('2028-12-14T12:00:00Z'))).toEqual({ startDate, endDate })
  })

  it('refuses the month in progress and later months, by the UTC clock the setup uses', () => {
    expect(() => profoundMonthWindow('2026-11', new Date('2026-11-30T23:59:59.999Z'))).toThrow(expect.objectContaining({ code: 'invalid_scope' }))
    expect(profoundMonthWindow('2026-11', new Date('2026-12-01T00:00:00.000Z'))).toEqual({ startDate: '2026-10-26', endDate: '2026-11-30' })
    expect(() => profoundMonthWindow('2026-12', new Date('2026-12-01T00:00:00.000Z'))).toThrow(expect.objectContaining({ code: 'invalid_scope' }))
    expect(() => profoundMonthWindow('2027-01', new Date('2026-12-14T12:00:00Z'))).toThrow(expect.objectContaining({ code: 'invalid_scope' }))
    expect(() => profoundMonthWindow('2026-13', new Date('2026-12-14T12:00:00Z'))).toThrow(expect.objectContaining({ code: 'invalid_scope' }))
  })

  it('gives no volume when Profound has no Month row for the month, so nothing from a week row is used', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-14T15:00:00Z'))
    const week = { country_code: 'USA', platform: 'chatgpt.com', matching_type: 'phrase_match', frequency: 'Week - Monday Start', date: '2026-10-05', volume: 90 }
    const fetcher = vi.fn<typeof fetch>(async () => Response.json({ info: { total_rows: 1, truncated: false }, data: [week] }))
    expect((await readProfoundVolume({ market: 'US', keyword: 'example term', month: MONTH }, { key: 'test-key', fetcher })).volume).toBeNull()
  })
})

describe('the saved scope, by the UTC clock', () => {
  const scope = (endDate: string, profoundMonth: string) => ({ startDate: '2026-11-01', endDate, channelIds: [ENGINE.id], profoundMonth })

  it('takes an end date up to the UTC day and the last finished UTC month, and nothing later', () => {
    const lastInstant = new Date('2026-11-30T23:59:59.999Z')
    expect(scopeSchema(lastInstant).safeParse(scope('2026-11-30', '2026-10')).success).toBe(true)
    expect(scopeSchema(lastInstant).safeParse(scope('2026-12-01', '2026-10')).success).toBe(false)
    expect(scopeSchema(lastInstant).safeParse(scope('2026-11-30', '2026-11')).success).toBe(false)
    const firstInstant = new Date('2026-12-01T00:00:00.000Z')
    expect(scopeSchema(firstInstant).safeParse(scope('2026-12-01', '2026-11')).success).toBe(true)
    expect(scopeSchema(firstInstant).safeParse(scope('2026-12-02', '2026-11')).success).toBe(false)
  })
})
