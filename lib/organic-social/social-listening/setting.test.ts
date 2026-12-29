import { afterEach, describe, expect, it, vi } from 'vitest'
import { ORGANIC_SOCIAL_SUBSECTIONS, organicSocialSubsections, resolveOrganicSubsection, type OrganicTabsClient } from '@/lib/constants'
import { toPortalSidebarClient } from '@/lib/portal/sidebar-client'
import type { Client } from '@/lib/db/schema'
import {
  SOCIAL_LISTENING_TAB_ID, hasSocialListeningTab, logMalformedSocialListeningSetting, parseSocialListeningSetting, socialListeningSettingProblem,
} from './setting'

// Made-up topic names: the repo is public.
const valid = { enabled: true, brandTopic: 'Topic A' }
const withIndustry = { ...valid, industryTopic: 'Topic B' }
const RM = { firstMonth: '2026-07', clientMonths: 2 }

describe('parseSocialListeningSetting', () => {
  it('absent, null or enabled not exactly true gives off', () => {
    for (const raw of [undefined, null, { brandTopic: 'Topic A' }, { ...valid, enabled: false }, { ...valid, enabled: 'true' }, { ...valid, enabled: 1 }]) {
      expect(parseSocialListeningSetting(raw)).toEqual({ kind: 'off' })
    }
  })

  it('a valid setting gives ok with the defaults filled', () => {
    expect(parseSocialListeningSetting(valid)).toEqual({ kind: 'ok', setting: { brandTopic: 'Topic A', industryTopic: null, industrySample: null, paid: null } })
    expect(parseSocialListeningSetting(withIndustry)).toEqual({ kind: 'ok', setting: { brandTopic: 'Topic A', industryTopic: 'Topic B', industrySample: null, paid: null } })
    expect(parseSocialListeningSetting({ ...withIndustry, industrySample: 10 })).toEqual({ kind: 'ok', setting: { brandTopic: 'Topic A', industryTopic: 'Topic B', industrySample: 10, paid: null } })
    expect(parseSocialListeningSetting({ ...withIndustry, industrySample: 1 }).kind).toBe('ok')
    expect(parseSocialListeningSetting({ ...withIndustry, industrySample: 100 }).kind).toBe('ok')
  })

  it('topics are kept without surrounding spaces, so they match the export title', () => {
    expect(parseSocialListeningSetting({ enabled: true, brandTopic: '  Topic A ', industryTopic: ' Topic B' }))
      .toEqual({ kind: 'ok', setting: { brandTopic: 'Topic A', industryTopic: 'Topic B', industrySample: null, paid: null } })
  })

  it('a bad key or value gives malformed with a reason naming the key and never the value', () => {
    const cases: [unknown, string][] = [
      // An unknown key, and a paidSheet that is not an object (spec 2026-12-02-paid-ads-sentiment-design.md, 3.1).
      [{ ...valid, paidSheet: 'SECRET-SHEET' }, 'paidSheet'],
      [{ ...valid, brandtopic: 'SECRET-TYPO' }, 'brandtopic'],
      // Topics: missing, not a string, empty or only spaces.
      [{ enabled: true }, 'brandTopic'],
      [{ ...valid, brandTopic: 7 }, 'brandTopic'],
      [{ ...valid, brandTopic: '' }, 'brandTopic'],
      [{ ...valid, brandTopic: '   ' }, 'brandTopic'],
      [{ ...valid, industryTopic: '' }, 'industryTopic'],
      [{ ...valid, industryTopic: '  ' }, 'industryTopic'],
      [{ ...valid, industryTopic: 12 }, 'industryTopic'],
      [{ ...valid, industryTopic: null }, 'industryTopic'],
      // The two topics the same, also once spaces are dropped.
      [{ ...valid, industryTopic: 'Topic A' }, 'industryTopic'],
      [{ ...valid, industryTopic: ' Topic A  ' }, 'industryTopic'],
      // industrySample: an integer 1 to 100, and only with an industry topic (R2-8).
      [{ ...withIndustry, industrySample: 0 }, 'industrySample'],
      [{ ...withIndustry, industrySample: 101 }, 'industrySample'],
      [{ ...withIndustry, industrySample: 10.5 }, 'industrySample'],
      [{ ...withIndustry, industrySample: -5 }, 'industrySample'],
      [{ ...withIndustry, industrySample: '10' }, 'industrySample'],
      [{ ...withIndustry, industrySample: null }, 'industrySample'],
      [{ ...withIndustry, industrySample: Number.NaN }, 'industrySample'],
      [{ ...valid, industrySample: 10 }, 'industrySample'],
      // Not an object at all.
      ['yes', 'socialListening'],
      [[valid], 'socialListening'],
    ]
    for (const [raw, key] of cases) {
      const r = parseSocialListeningSetting(raw)
      expect(r.kind, JSON.stringify(raw)).toBe('malformed')
      const reason = (r as { reason: string }).reason
      expect(reason, JSON.stringify(raw)).toContain(key)
      for (const v of ['SECRET', 'Topic A', 'Topic B', '10.5', '101']) expect(reason, JSON.stringify(raw)).not.toContain(v)
    }
  })
})

// Made-up values: the repo is public. A sheet id is any 20 to 100 letters, digits, - or _.
const SHEET = 'SECRETsheetIdSECRETsheetId0123'
const paidOk = { sheetId: SHEET, brandName: 'Acme Care', definitions: 'senior-care' }

describe('paidSheet (Paid Ads Sentiment, spec 3.1)', () => {
  it('absent gives paid null', () => {
    const r = parseSocialListeningSetting(valid)
    expect(r.kind === 'ok' && r.setting.paid).toBeNull()
  })

  it('a valid paidSheet gives paid with the New York zone by default, trimmed', () => {
    const r = parseSocialListeningSetting({ ...valid, paidSheet: { ...paidOk, brandName: '  Acme Care ' } })
    expect(r).toEqual({ kind: 'ok', setting: { brandTopic: 'Topic A', industryTopic: null, industrySample: null,
      paid: { sheetId: SHEET, brandName: 'Acme Care', definitions: 'senior-care', timeZone: 'America/New_York', layout: 'engagement' } } })
    const z = parseSocialListeningSetting({ ...valid, paidSheet: { ...paidOk, timeZone: 'America/Chicago' } })
    expect(z.kind === 'ok' && z.setting.paid?.timeZone).toBe('America/Chicago')
  })

  it('layout is engagement by default, or monthly-list (spec D23)', () => {
    const d = parseSocialListeningSetting({ ...valid, paidSheet: paidOk })
    expect(d.kind === 'ok' && d.setting.paid?.layout).toBe('engagement')
    const l = parseSocialListeningSetting({ ...valid, paidSheet: { ...paidOk, layout: 'monthly-list' } })
    expect(l.kind === 'ok' && l.setting.paid?.layout).toBe('monthly-list')
    const e = parseSocialListeningSetting({ ...valid, paidSheet: { ...paidOk, layout: 'engagement' } })
    expect(e.kind === 'ok' && e.setting.paid?.layout).toBe('engagement')
  })

  it('a bad paidSheet makes the whole setting malformed, naming the key and never the value', () => {
    const cases: [unknown, string][] = [
      [{ ...paidOk, sheetId: 'SECRET' }, 'paidSheet.sheetId'],
      [{ ...paidOk, sheetId: 'SECRET has spaces in it ok' }, 'paidSheet.sheetId'],
      [{ ...paidOk, brandName: '   ' }, 'paidSheet.brandName'],
      [{ ...paidOk, brandName: 7 }, 'paidSheet.brandName'],
      [{ ...paidOk, definitions: 'SECRET-retail' }, 'paidSheet.definitions'],
      [{ sheetId: SHEET, brandName: 'Acme Care' }, 'paidSheet.definitions'],
      [{ ...paidOk, timeZone: 'SECRET/NotAZone' }, 'paidSheet.timeZone'],
      [{ ...paidOk, layout: 'SECRET-layout' }, 'paidSheet.layout'],
      [{ ...paidOk, layout: 3 }, 'paidSheet.layout'],
      [{ ...paidOk, sheet: 'SECRET' }, 'paidSheet'],
      [['SECRET'], 'paidSheet'],
      [null, 'paidSheet'],
    ]
    for (const [paidSheet, key] of cases) {
      const r = parseSocialListeningSetting({ ...valid, paidSheet })
      expect(r.kind, JSON.stringify(paidSheet)).toBe('malformed')
      const reason = (r as { reason: string }).reason
      expect(reason, JSON.stringify(paidSheet)).toContain(key)
      for (const v of ['SECRET', 'Acme', 'Chicago']) expect(reason, JSON.stringify(paidSheet)).not.toContain(v)
    }
  })
})

describe('hasSocialListeningTab', () => {
  const dsc = (s: unknown, months = true) => ({ socialListening: s, ...(months ? { reportingMonths: RM } : {}) })

  it('is true only with a valid setting and reporting months', () => {
    expect(hasSocialListeningTab({ dashSocialConfig: dsc(valid) })).toBe(true)
    expect(hasSocialListeningTab({ dashSocialConfig: dsc(withIndustry) })).toBe(true)
    expect(hasSocialListeningTab({ dashSocialConfig: dsc(valid, false) })).toBe(false)
    expect(hasSocialListeningTab({ dashSocialConfig: dsc({ ...valid, paidSheet: 'x' }) })).toBe(false)
    expect(hasSocialListeningTab({ dashSocialConfig: dsc({ ...valid, enabled: false }) })).toBe(false)
    expect(hasSocialListeningTab({ dashSocialConfig: { reportingMonths: RM } })).toBe(false)
    expect(hasSocialListeningTab({ dashSocialConfig: null })).toBe(false)
    expect(hasSocialListeningTab({})).toBe(false)
  })

  it('hidden_reports holding the tab id hides it first, whichever record it is', () => {
    expect(SOCIAL_LISTENING_TAB_ID).toBe('organic-social-listening')
    expect(hasSocialListeningTab({ dashSocialConfig: dsc(valid), hiddenReports: [SOCIAL_LISTENING_TAB_ID] })).toBe(false)
    expect(hasSocialListeningTab({ socialListeningTab: true, hiddenReports: [SOCIAL_LISTENING_TAB_ID] })).toBe(false)
  })

  it("a trimmed record's boolean decides, without reading the setting (R2-6)", () => {
    expect(hasSocialListeningTab({ socialListeningTab: true })).toBe(true)
    expect(hasSocialListeningTab({ socialListeningTab: true, dashSocialConfig: {} })).toBe(true)
    expect(hasSocialListeningTab({ socialListeningTab: false, dashSocialConfig: dsc(valid) })).toBe(false)
  })
})

describe('socialListeningSettingProblem', () => {
  it('is null when the setting is off or usable', () => {
    expect(socialListeningSettingProblem({})).toBeNull()
    expect(socialListeningSettingProblem({ dashSocialConfig: null })).toBeNull()
    expect(socialListeningSettingProblem({ dashSocialConfig: { reportingMonths: RM } })).toBeNull()
    expect(socialListeningSettingProblem({ dashSocialConfig: { socialListening: valid, reportingMonths: RM } })).toBeNull()
  })

  it('names a malformed setting, or a valid one on a client without reporting months', () => {
    expect(socialListeningSettingProblem({ dashSocialConfig: { socialListening: { ...valid, paidSheet: 'x' }, reportingMonths: RM } })).toMatch(/paidSheet/)
    expect(socialListeningSettingProblem({ dashSocialConfig: { socialListening: valid } })).toMatch(/reportingMonths/)
  })
})

describe('logMalformedSocialListeningSetting', () => {
  afterEach(() => vi.restoreAllMocks())
  it('warns once with the slug and the reason, under the [social-listening] prefix', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    logMalformedSocialListeningSetting('a-client', 'industrySample must be an integer from 1 to 100')
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toBe('[social-listening] the socialListening setting is not usable, so the tab is off slug=a-client: industrySample must be an integer from 1 to 100')
  })
})

describe('the Organic Social tab list', () => {
  // A Renaissance-shaped client: its dash_social_config by shape (placeholders for every identifier, see
  // lib/organic-social/renaissance-locked-settings.test.ts), on reporting months, with no socialListening setting.
  const RENAISSANCE_SHAPED = {
    slug: 'a-client', name: 'A', logoUrl: null, enabledReports: ['organic-social'], hiddenReports: ['technical-audit', 'content-impact'],
    dashSocialConfig: { brandId: 1, ytdSheets: { 2026: { tab: 'Tab', sheetId: 'placeholder' } }, chartNotes: true, ownHandles: { instagram: 'own-handle' }, reportingMonths: RM },
  } as unknown as Client
  // Written out from organicSocialSubsections before this change (2026-11-19), so a change to it fails here.
  const TODAY = [
    { id: null, label: 'Overview', channel: null },
    { id: 'organic-influencer', label: 'Influencer', channel: null, view: 'influencer' },
    { id: 'organic-instagram', label: 'Instagram', channel: 'INSTAGRAM' },
    { id: 'organic-facebook', label: 'Facebook', channel: 'FACEBOOK' },
    { id: 'organic-linkedin', label: 'LinkedIn', channel: 'LINKEDIN' },
    { id: 'organic-x', label: 'X', channel: 'TWITTER' },
  ]
  const withSetting = (s: unknown, o: { rm?: boolean; hidden?: string[] } = {}) => {
    const { reportingMonths, ...rest } = (RENAISSANCE_SHAPED.dashSocialConfig ?? {}) as Record<string, unknown>
    return {
      ...RENAISSANCE_SHAPED,
      hiddenReports: o.hidden ?? RENAISSANCE_SHAPED.hiddenReports,
      dashSocialConfig: { ...rest, ...(o.rm === false ? {} : { reportingMonths }), socialListening: s },
    } as unknown as Client
  }
  const ids = (c: OrganicTabsClient) => organicSocialSubsections(c).map((s) => s.id)

  it('the Social Listening tab is last in the list, with no channel and its own view', () => {
    expect(ORGANIC_SOCIAL_SUBSECTIONS.at(-1)).toEqual({ id: 'organic-social-listening', label: 'Social Listening', channel: null, view: 'social-listening' })
  })

  it('a Renaissance-shaped client (no setting) gets exactly today\'s tab list, from the full row and from the portal record', () => {
    expect(organicSocialSubsections(RENAISSANCE_SHAPED)).toEqual(TODAY)
    expect(organicSocialSubsections(toPortalSidebarClient(RENAISSANCE_SHAPED))).toEqual(TODAY)
    expect(toPortalSidebarClient(RENAISSANCE_SHAPED)).not.toHaveProperty('socialListeningTab')
  })

  it('a client with the setting and reporting months gets the tab last; the report still opens on Overview', () => {
    const c = withSetting(withIndustry)
    expect(organicSocialSubsections(c)).toEqual([...TODAY, { id: 'organic-social-listening', label: 'Social Listening', channel: null, view: 'social-listening' }])
    expect(resolveOrganicSubsection(c).id).toBeNull()
    expect(resolveOrganicSubsection(c, 'organic-social-listening').view).toBe('social-listening')
  })

  it('with Overview hidden the report still opens on a platform tab, and the tab stays last', () => {
    const c = withSetting(valid, { hidden: ['organic-overview'] })
    expect(ids(c)).toEqual(['organic-instagram', 'organic-influencer', 'organic-facebook', 'organic-linkedin', 'organic-x', 'organic-social-listening'])
    expect(resolveOrganicSubsection(c).id).toBe('organic-instagram')
  })

  it.each([
    ['with the setting and reporting months', withSetting(valid), true],
    ['without the setting', RENAISSANCE_SHAPED, false],
    ['with the setting but no reporting months', withSetting(valid, { rm: false }), false],
    ['with a malformed setting', withSetting({ ...valid, paidSheet: 'x' }), false],
    ['with the setting, the tab hidden', withSetting(valid, { hidden: ['organic-social-listening'] }), false],
  ])('a full row and its trimmed portal record give the same tab ids: %s', (_, c, expected) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(ids(c).includes('organic-social-listening')).toBe(expected)
    expect(ids(toPortalSidebarClient(c))).toEqual(ids(c))
    vi.restoreAllMocks()
  })

  it('a hand-typed Social Listening subsection on a client without the tab resolves to the first tab, as any unknown tab does', () => {
    expect(resolveOrganicSubsection(RENAISSANCE_SHAPED, 'organic-social-listening').id).toBeNull()
  })
})

describe('firstMonth (the tab starts after the client\'s first reporting month)', () => {
  it('absent leaves the setting exactly as before', () => {
    const p = parseSocialListeningSetting(valid)
    expect(p.kind === 'ok' && 'firstMonth' in p.setting).toBe(false)
  })
  it('a YYYY-MM month is kept', () => {
    expect(parseSocialListeningSetting({ ...valid, firstMonth: '2026-11' })).toEqual({ kind: 'ok', setting: { brandTopic: 'Topic A', industryTopic: null, industrySample: null, paid: null, firstMonth: '2026-11' } })
  })
  it('anything else is malformed, naming the key and never the value', () => {
    for (const v of ['2026-13', '2026-1', 'Nov', 202611, null, '2026-11-01', ' 2026-11']) {
      const p = parseSocialListeningSetting({ ...valid, firstMonth: v })
      expect(p).toEqual({ kind: 'malformed', reason: 'firstMonth is not a YYYY-MM month' })
    }
  })
})

describe('socialListening.unowned', () => {
  const base = { enabled: true, brandTopic: 'Topic A' }
  const parse = (unowned: unknown) => parseSocialListeningSetting({ ...base, unowned })
  it('absent: no key at all, so every client reads as before', () => {
    const r = parseSocialListeningSetting(base)
    expect(r.kind === 'ok' && 'unowned' in r.setting).toBe(false)
  })
  it('the filter is trimmed and clientsSee defaults to false', () => {
    expect(parse({ filter: ' Made Up Owned ' })).toMatchObject({ kind: 'ok', setting: { unowned: { filter: 'Made Up Owned', clientsSee: false } } })
    expect(parse({ filter: 'Made Up Owned', clientsSee: true })).toMatchObject({ kind: 'ok', setting: { unowned: { clientsSee: true } } })
  })
  it('anything else is malformed, and the reason never holds the value', () => {
    for (const bad of [null, [], 'x', {}, { filter: '' }, { filter: '  ' }, { filter: 3 }, { filter: 'Secret A, Secret B' }, { filter: 'Secret', clientsSee: 'yes' }, { filter: 'Secret', extra: 1 }]) {
      const r = parse(bad)
      expect(r.kind, JSON.stringify(bad)).toBe('malformed')
      expect(r.kind === 'malformed' && r.reason).not.toContain('Secret')
    }
  })
})
