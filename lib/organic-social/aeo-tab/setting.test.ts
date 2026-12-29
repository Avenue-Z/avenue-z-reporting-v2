import { afterEach, describe, expect, it, vi } from 'vitest'
import { AEO_TAB_ID, hasAeoInformedTab, logMalformedAeoSetting, parseAeoInformedSetting } from './setting'

const valid = { enabled: true, allTimeFrom: '2026-01-22' }

describe('parseAeoInformedSetting', () => {
  it('absent, null or enabled not exactly true gives off', () => {
    for (const raw of [undefined, null, { allTimeFrom: '2026-01-22' }, { ...valid, enabled: false }, { ...valid, enabled: 'true' }, { ...valid, enabled: 1 }]) {
      expect(parseAeoInformedSetting(raw)).toEqual({ kind: 'off' })
    }
  })
  it('a valid setting gives ok with the defaults filled', () => {
    expect(parseAeoInformedSetting(valid)).toEqual({ kind: 'ok', setting: { allTimeFrom: '2026-01-22', selector: 'Organic Social', fourthGraph: 'instagram', minCompetitors: 2, leaveOutChannels: [] } })
    expect(parseAeoInformedSetting({ ...valid, selector: 'Social', fourthGraph: 'tiktok' })).toEqual({ kind: 'ok', setting: { allTimeFrom: '2026-01-22', selector: 'Social', fourthGraph: 'tiktok', minCompetitors: 2, leaveOutChannels: [] } })
  })
  it('a bad allTimeFrom, selector or fourthGraph, or an unknown key, gives malformed with a reason naming the key and never the value', () => {
    const cases: [unknown, string][] = [
      [{ ...valid, allTimeFrom: undefined }, 'allTimeFrom'],
      [{ ...valid, allTimeFrom: '2026-1-22' }, 'allTimeFrom'],
      [{ ...valid, allTimeFrom: '2026-02-30' }, 'allTimeFrom'],
      [{ ...valid, allTimeFrom: 20260122 }, 'allTimeFrom'],
      [{ ...valid, selector: '' }, 'selector'],
      [{ ...valid, selector: '   ' }, 'selector'],
      [{ ...valid, selector: 7 }, 'selector'],
      [{ ...valid, fourthGraph: 'linkedin' }, 'fourthGraph'],
      [{ ...valid, fourthGraph: 'youtube' }, 'fourthGraph'],
      [{ ...valid, fourthGraph: 'reddit' }, 'fourthGraph'],
      [{ ...valid, fourthGraph: 'TikTok' }, 'fourthGraph'],
      [{ ...valid, fourthgraph: 'tiktok' }, 'fourthgraph'],
      ['yes', 'aeoInformedSocial'],
      [[valid], 'aeoInformedSocial'],
    ]
    for (const [raw, key] of cases) {
      const r = parseAeoInformedSetting(raw)
      expect(r.kind, JSON.stringify(raw)).toBe('malformed')
      const reason = (r as { reason: string }).reason
      expect(reason).toContain(key)
      for (const v of ['2026-1-22', '2026-02-30', 'linkedin', 'youtube', 'reddit', 'TikTok']) if (!key.includes(v)) expect(reason).not.toContain(v)
    }
  })
})

describe('the design key (Organic Social design overhaul: accepted before any config gets it)', () => {
  it('design "kit" gives ok, with design set and every other field as before', () => {
    expect(parseAeoInformedSetting({ ...valid, design: 'kit' })).toEqual({
      kind: 'ok', setting: { allTimeFrom: '2026-01-22', selector: 'Organic Social', fourthGraph: 'instagram', minCompetitors: 2, leaveOutChannels: [], design: 'kit' },
    })
  })
  it('without design, the parsed setting has no design field at all, so today\'s results are unchanged', () => {
    const r = parseAeoInformedSetting(valid)
    expect(r.kind).toBe('ok')
    expect('design' in (r as { setting: object }).setting).toBe(false)
  })
  it('any other design value is malformed, naming the key and never the value', () => {
    for (const design of ['v2', 'Kit', '', true, 1, null]) {
      const r = parseAeoInformedSetting({ ...valid, design })
      expect(r.kind, JSON.stringify(design)).toBe('malformed')
      const reason = (r as { reason: string }).reason
      expect(reason).toContain('design')
      if (typeof design === 'string' && design) expect(reason).not.toContain(`"${design}"`)
    }
  })
  it('a client with design "kit" and a Peec project still gets the tab', () => {
    expect(hasAeoInformedTab({ dashSocialConfig: { aeoInformedSocial: { ...valid, design: 'kit' } }, peecCustomerProjectId: 'p-1' })).toBe(true)
  })
})

describe('the hideFourthGraph key (feedback 2026-12-01: Renaissance has no Instagram citations)', () => {
  it('true gives ok with hideFourthGraph set and every other field as before', () => {
    expect(parseAeoInformedSetting({ ...valid, hideFourthGraph: true })).toEqual({
      kind: 'ok', setting: { allTimeFrom: '2026-01-22', selector: 'Organic Social', fourthGraph: 'instagram', minCompetitors: 2, leaveOutChannels: [], hideFourthGraph: true },
    })
  })
  it('false or absent leaves the parsed setting exactly as today, with no hideFourthGraph field', () => {
    const today = parseAeoInformedSetting(valid)
    expect(parseAeoInformedSetting({ ...valid, hideFourthGraph: false })).toEqual(today)
    expect('hideFourthGraph' in (today as { setting: object }).setting).toBe(false)
  })
  it('any non-boolean is malformed, naming the key and never the value', () => {
    for (const hideFourthGraph of ['yes', 'true', 1, 0, null, {}]) {
      const r = parseAeoInformedSetting({ ...valid, hideFourthGraph })
      expect(r.kind, JSON.stringify(hideFourthGraph)).toBe('malformed')
      const reason = (r as { reason: string }).reason
      expect(reason).toBe('hideFourthGraph must be true or false')
    }
  })
  it('works together with design "kit" and TikTok', () => {
    expect(parseAeoInformedSetting({ ...valid, fourthGraph: 'tiktok', design: 'kit', hideFourthGraph: true })).toEqual({
      kind: 'ok', setting: { allTimeFrom: '2026-01-22', selector: 'Organic Social', fourthGraph: 'tiktok', minCompetitors: 2, leaveOutChannels: [], design: 'kit', hideFourthGraph: true },
    })
  })
})

describe('hasAeoInformedTab', () => {
  const dsc = (s: unknown) => ({ aeoInformedSocial: s })
  it('is true only with a valid setting and a non-empty Peec project id', () => {
    expect(hasAeoInformedTab({ dashSocialConfig: dsc(valid), peecCustomerProjectId: 'or_p' })).toBe(true)
    expect(hasAeoInformedTab({ dashSocialConfig: dsc(valid), peecCustomerProjectId: null })).toBe(false)
    expect(hasAeoInformedTab({ dashSocialConfig: dsc(valid), peecCustomerProjectId: '  ' })).toBe(false)
    expect(hasAeoInformedTab({ dashSocialConfig: dsc(valid) })).toBe(false)
    expect(hasAeoInformedTab({ dashSocialConfig: dsc({ ...valid, fourthGraph: 'reddit' }), peecCustomerProjectId: 'or_p' })).toBe(false)
    expect(hasAeoInformedTab({ dashSocialConfig: {}, peecCustomerProjectId: 'or_p' })).toBe(false)
    expect(hasAeoInformedTab({ dashSocialConfig: null, peecCustomerProjectId: 'or_p' })).toBe(false)
    expect(hasAeoInformedTab({})).toBe(false)
  })
  it('a record carrying aeoInformedTab returns it without reading the setting', () => {
    expect(hasAeoInformedTab({ aeoInformedTab: true })).toBe(true)
    expect(hasAeoInformedTab({ aeoInformedTab: false, dashSocialConfig: dsc(valid), peecCustomerProjectId: 'or_p' })).toBe(false)
  })
  it('hidden_reports containing organic-aeo-informed gives false, whichever record it is', () => {
    expect(AEO_TAB_ID).toBe('organic-aeo-informed')
    expect(hasAeoInformedTab({ dashSocialConfig: dsc(valid), peecCustomerProjectId: 'or_p', hiddenReports: [AEO_TAB_ID] })).toBe(false)
    expect(hasAeoInformedTab({ aeoInformedTab: true, hiddenReports: [AEO_TAB_ID] })).toBe(false)
  })
})

describe('logMalformedAeoSetting', () => {
  afterEach(() => vi.restoreAllMocks())
  it('warns once with the slug and the reason, under the [aeo-informed] prefix', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    logMalformedAeoSetting('a-client', 'fourthGraph must be instagram or tiktok')
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toBe('[aeo-informed] the aeoInformedSocial setting is not usable, so the tab is off slug=a-client: fourthGraph must be instagram or tiktok')
  })
})

// Spec 2026-12-28-aeo-tab-concept-rebuild.md, 4.7.
describe('minCompetitors and leaveOutChannels', () => {
  const setting = (over: Record<string, unknown>) => parseAeoInformedSetting({ ...valid, ...over })
  it('take their defaults: 2, and nothing left out', () => {
    expect(setting({})).toMatchObject({ kind: 'ok', setting: { minCompetitors: 2, leaveOutChannels: [] } })
  })
  it('a min from 1 to 5 is kept', () => {
    for (const n of [1, 5]) expect(setting({ minCompetitors: n })).toMatchObject({ kind: 'ok', setting: { minCompetitors: n } })
  })
  it('the leave-out list is normalized, deduped and sorted, so its order never changes a lock key', () => {
    expect(setting({ leaveOutChannels: ['Zed Co', 'ACME cyber', 'Acme, Cyber'] })).toMatchObject({ setting: { leaveOutChannels: ['acme cyber', 'zed co'] } })
  })
  it.each([
    [{ minCompetitors: 0 }], [{ minCompetitors: 6 }], [{ minCompetitors: 1.5 }], [{ minCompetitors: '2' }], [{ minCompetitors: null }],
  ])('refuses %j, naming the key', (bad) => expect(setting(bad)).toEqual({ kind: 'malformed', reason: 'minCompetitors must be a whole number from 1 to 5' }))
  it.each([
    [{ leaveOutChannels: 'Secret Co' }], [{ leaveOutChannels: [''] }], [{ leaveOutChannels: ['!!'] }], [{ leaveOutChannels: [1] }], [{ leaveOutChannels: null }],
    [{ leaveOutChannels: Array.from({ length: 51 }, (_, i) => `c${i}`) }],
  ])('refuses %j, naming the key and never a value', (bad) =>
    expect(setting(bad)).toEqual({ kind: 'malformed', reason: 'leaveOutChannels must be a list of up to 50 channel names' }))
  it('design, fourthGraph and hideFourthGraph are still accepted: an unknown key would hide the tab', () => {
    expect(setting({ design: 'kit', fourthGraph: 'tiktok', hideFourthGraph: true }).kind).toBe('ok')
  })
})
