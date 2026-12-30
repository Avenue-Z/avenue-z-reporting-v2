import { describe, expect, test } from 'vitest'
import { resolveCommentaryView, COMMENTARY_VIEWS, isCommentaryViewKey, orgSocialChannelViewKey, recommendationsViewKeyFor } from './views'
import { CHANNELS, CHANNEL_LABEL } from '@/lib/organic-social/metrics'

describe('isCommentaryViewKey', () => {
  test('accepts the 7 canonical keys', () => {
    for (const k of Object.keys(COMMENTARY_VIEWS)) expect(isCommentaryViewKey(k)).toBe(true)
  })
  test('rejects non-canonical keys', () => {
    for (const k of ['ga4', 'exec-summary', 'paid-media', '', 'commentary']) {
      expect(isCommentaryViewKey(k)).toBe(false)
    }
  })
})

test('isCommentaryViewKey accepts peec-ai:technical-audit', () => {
  expect(isCommentaryViewKey('peec-ai:technical-audit')).toBe(true)
  expect(COMMENTARY_VIEWS['peec-ai:technical-audit']).toEqual({ label: 'AEO Technical Audit', owner: 'AEO' })
  expect(recommendationsViewKeyFor('peec-ai:technical-audit')).toBe('peec-ai:technical-audit:recommendations')
})

describe('resolveCommentaryView', () => {
  test('AEO tabs', () => {
    expect(resolveCommentaryView('peec-ai')).toBe('peec-ai')
    expect(resolveCommentaryView('peec-ai', 'pr-influence')).toBe('peec-ai:pr-influence')
    expect(resolveCommentaryView('peec-ai', 'content-impact')).toBe('peec-ai:content-impact')
    expect(resolveCommentaryView('peec-ai', 'technical-audit')).toBeNull() // out of scope
  })
  test('paid search aliases collapse to one key', () => {
    expect(resolveCommentaryView('google-ads')).toBe('paid-search')                 // deep-link route
    expect(resolveCommentaryView('paid-media', 'paid-search')).toBe('paid-search')  // SPA route, Paid Search subsection
  })
  test('paid media overview has no commentary box', () => {
    // Overview is the new default landing (item 5) and has no commentary box (item 6).
    expect(resolveCommentaryView('paid-media')).toBeNull()
  })
  test('meta aliases collapse to one key', () => {
    expect(resolveCommentaryView('meta-ads')).toBe('meta-ads')            // deep-link + portal SPA
    expect(resolveCommentaryView('paid-media', 'meta')).toBe('meta-ads')  // dashboard SPA
  })
  test('linkedin aliases collapse to one key', () => {
    expect(resolveCommentaryView('linkedin-ads')).toBe('linkedin-ads')
    expect(resolveCommentaryView('paid-media', 'linkedin')).toBe('linkedin-ads')
  })
  test('organic social', () => {
    expect(resolveCommentaryView('organic-social')).toBe('organic-social')
  })
  test('out-of-scope tabs return null', () => {
    expect(resolveCommentaryView('ga4')).toBeNull()
    expect(resolveCommentaryView('exec-summary')).toBeNull()
    expect(resolveCommentaryView('paid-media', 'unknown')).toBeNull()
  })
  test('every canonical key has a registry entry', () => {
    const keys = ['peec-ai','peec-ai:pr-influence','peec-ai:content-impact','paid-search','meta-ads','linkedin-ads','organic-social'] as const
    for (const k of keys) expect(COMMENTARY_VIEWS[k]).toBeDefined()
  })
})

describe('organic social per-channel commentary keys', () => {
  test('orgSocialChannelViewKey lowercases the Dash channel', () => {
    expect(orgSocialChannelViewKey('INSTAGRAM')).toBe('organic-social:instagram')
    expect(orgSocialChannelViewKey('FACEBOOK')).toBe('organic-social:facebook')
    expect(orgSocialChannelViewKey('TWITTER')).toBe('organic-social:twitter')
    expect(orgSocialChannelViewKey('LINKEDIN')).toBe('organic-social:linkedin')
  })
  test('every channel has a registry entry the guard accepts', () => {
    for (const c of CHANNELS) {
      const k = orgSocialChannelViewKey(c)
      expect(COMMENTARY_VIEWS[k]).toBeDefined()
      expect(isCommentaryViewKey(k)).toBe(true)
    }
  })
  test('channel labels use the Dash display name (X for Twitter)', () => {
    expect(COMMENTARY_VIEWS[orgSocialChannelViewKey('INSTAGRAM')].label).toBe('Organic Social — Instagram')
    expect(COMMENTARY_VIEWS[orgSocialChannelViewKey('TWITTER')].label).toBe('Organic Social — X')
  })
})

describe('recommendations keys', () => {
  test('Overview and every channel get a recommendations key the guard accepts', () => {
    expect(isCommentaryViewKey('organic-social:recommendations')).toBe(true)
    for (const c of CHANNELS) {
      const k = `${orgSocialChannelViewKey(c)}:recommendations`
      expect(isCommentaryViewKey(k)).toBe(true)
      expect(COMMENTARY_VIEWS[k as keyof typeof COMMENTARY_VIEWS].label).toBe(`Organic Social — ${CHANNEL_LABEL[c]} — Recommendations`)
    }
    expect(COMMENTARY_VIEWS['organic-social:recommendations'].label).toBe('Organic Social — Recommendations')
  })
  test('the recommendations key is derived from the box key, Organic Social only', () => {
    expect(recommendationsViewKeyFor('organic-social')).toBe('organic-social:recommendations')
    expect(recommendationsViewKeyFor('organic-social:instagram')).toBe('organic-social:instagram:recommendations')
    expect(recommendationsViewKeyFor('peec-ai')).toBe('peec-ai:recommendations')
    expect(recommendationsViewKeyFor('paid-search')).toBeNull()
  })
  test('a recommendations key is never derived twice', () => {
    expect(recommendationsViewKeyFor('organic-social:recommendations' as never)).toBeNull()
  })
})

test('the Influencer tab keeps Insights and has no Recommendations key (Jasmine, 10/9)', () => {
  expect(isCommentaryViewKey('organic-social:influencer')).toBe(true)
  expect(recommendationsViewKeyFor('organic-social:influencer')).toBeNull()
  expect(isCommentaryViewKey('organic-social:influencer:recommendations')).toBe(false)
  expect(COMMENTARY_VIEWS['organic-social:influencer'].label).toBe('Organic Social — Influencer')
  // every other Organic Social box keeps its Recommendations key
  expect(recommendationsViewKeyFor('organic-social')).toBe('organic-social:recommendations')
  expect(recommendationsViewKeyFor('organic-social:instagram')).toBe('organic-social:instagram:recommendations')
})

test('the AEO Informed Social tab has its own Insights key and no Recommendations key (spec 2026-11-12 section 1)', () => {
  expect(isCommentaryViewKey('organic-social:aeo-informed')).toBe(true)
  expect(recommendationsViewKeyFor('organic-social:aeo-informed')).toBeNull()
  expect(isCommentaryViewKey('organic-social:aeo-informed:recommendations')).toBe(false)
  expect(COMMENTARY_VIEWS['organic-social:aeo-informed']).toEqual({ label: 'Organic Social, AEO Informed Social', owner: 'Jasmine / Kyleah' })
})

describe('Social Listening analysis box keys (spec section 9)', () => {
  test('every box key is canonical, has a "Social Listening, ..." entry and no Recommendations key', async () => {
    const { SL_BOX_IDS, slBoxViewKey } = await import('@/lib/organic-social/social-listening/boxes')
    // 27 since 2026-11-24: b-mediasent, the media types by sentiment box (Social Listening Unit D); 35 with the 8 Paid Ads
    // Sentiment boxes (spec 2026-12-02-paid-ads-sentiment-design.md, 8.2); 47 with the 12 "Without brand-owned" boxes (spec 2026-12-29).
    expect(SL_BOX_IDS).toHaveLength(47)
    for (const id of SL_BOX_IDS) {
      const k = slBoxViewKey(id)
      expect(isCommentaryViewKey(k)).toBe(true)
      expect(COMMENTARY_VIEWS[k]).toEqual({ label: expect.stringMatching(/^Social Listening, /), owner: 'Savannah / Jasmine' })
      expect(recommendationsViewKeyFor(k)).toBeNull()
    }
  })
  test('no route resolves to a box key: boxes are rendered by the tab, not by a route', () => {
    expect(resolveCommentaryView('organic-social', 'social-listening')).toBe('organic-social')
  })
})

describe('Organic Social chart analysis box keys (spec 2026-11-30 section 4.1)', () => {
  test('every box key is canonical, labelled "Organic Social, <tab>, <chart>", Organic Social owner, no Recommendations key', async () => {
    const { CHART_BOX_IDS, CHART_BOX_LABEL, chartBoxViewKey } = await import('@/lib/organic-social/chart-boxes')
    for (const id of CHART_BOX_IDS) {
      const k = chartBoxViewKey(id)
      expect(isCommentaryViewKey(k)).toBe(true)
      expect(COMMENTARY_VIEWS[k]).toEqual({ label: `Organic Social, ${CHART_BOX_LABEL[id]}`, owner: 'Jasmine / Kyleah' })
      expect(recommendationsViewKeyFor(k)).toBeNull()
    }
  })
  test('the registry gained exactly the chart box keys (30); nothing else starts with the box prefix', async () => {
    const { CHART_BOX_IDS, CHART_BOX_PREFIX } = await import('@/lib/organic-social/chart-boxes')
    const keys = Object.keys(COMMENTARY_VIEWS).filter((k) => !k.startsWith('organic-social:aeo-informed:chart:')) // the 15 AEO graph boxes: aeo-tab/boxes.test.ts
    const boxKeys = keys.filter((k) => k.startsWith(CHART_BOX_PREFIX))
    expect(boxKeys).toHaveLength(CHART_BOX_IDS.length)
    expect(CHART_BOX_IDS).toHaveLength(30)
    // Every key registered before #539: 3 AEO, 3 paid, Organic Social, 5 channels, 6 Recommendations, Influencer, AEO
    // Informed Social, 35 Social Listening boxes (27, then 8 Paid Ads Sentiment boxes); plus the AEO Technical Audit
    // snapshot page (#534). Then YouTube's channel view and its Recommendations view (spec 2026-12-14-youtube-tab-design.md
    // 4.3), 58 in all. Plus the 13 AEO section boxes and 3 AEO Recommendations boxes (spec 6.1): 74.
    // Plus the 12 Social Listening boxes without brand-owned results (spec 2026-12-29): 86.
    expect(keys.length - boxKeys.length).toBe(86)
  })
})

describe('AEO section and Recommendations box keys (spec 6.1)', () => {
  const SECTION_KEYS = [
    'peec-ai:section:kpis', 'peec-ai:section:visibility', 'peec-ai:section:models', 'peec-ai:section:topics', 'peec-ai:section:sources',
    'peec-ai:content-impact:section:kpis', 'peec-ai:content-impact:section:content', 'peec-ai:content-impact:section:discovery',
    'peec-ai:content-impact:section:momentum', 'peec-ai:content-impact:section:crawlers',
    'peec-ai:technical-audit:section:health', 'peec-ai:technical-audit:section:change', 'peec-ai:technical-audit:section:issues',
  ] as const
  const RECOMMENDATIONS_KEYS = ['peec-ai:recommendations', 'peec-ai:content-impact:recommendations', 'peec-ai:technical-audit:recommendations'] as const
  const tabOf = (k: string) => (k.includes(':section:') ? k.split(':section:')[0] : k.replace(/:recommendations$/, '')) as 'peec-ai' | 'peec-ai:content-impact' | 'peec-ai:technical-audit'

  test('all 13 section keys and 3 Recommendations keys are accepted, each with its tab owner', () => {
    for (const k of [...SECTION_KEYS, ...RECOMMENDATIONS_KEYS]) {
      expect(isCommentaryViewKey(k)).toBe(true)
      expect(COMMENTARY_VIEWS[k as keyof typeof COMMENTARY_VIEWS].owner).toBe(COMMENTARY_VIEWS[tabOf(k)].owner)
    }
  })
  test('labels follow "<tab>, <section>" without a dash', () => {
    expect(COMMENTARY_VIEWS['peec-ai:section:kpis'].label).toBe('AEO Overview, Snapshot KPIs')
    expect(COMMENTARY_VIEWS['peec-ai:recommendations'].label).toBe('AEO Overview, Recommendations')
  })
  test('the registry gained exactly those 16 keys under the AEO tabs', () => {
    const keys = Object.keys(COMMENTARY_VIEWS).filter((k) => k.startsWith('peec-ai:') && /:(section:|recommendations)/.test(k))
    expect(keys.sort()).toEqual([...SECTION_KEYS, ...RECOMMENDATIONS_KEYS].sort())
  })
  test('recommendationsViewKeyFor reaches the tabs that have one', () => {
    expect(recommendationsViewKeyFor('peec-ai')).toBe('peec-ai:recommendations')
    expect(recommendationsViewKeyFor('peec-ai:pr-influence')).toBeNull()
  })
  test('unknown section keys are refused', () => {
    for (const k of ['peec-ai:section:nope', 'peec-ai:pr-influence:section:kpis', 'peec-ai:pr-influence:recommendations', 'peec-ai:section:']) {
      expect(isCommentaryViewKey(k)).toBe(false)
    }
  })
  test('a section key has no Recommendations key', () => {
    expect(recommendationsViewKeyFor('peec-ai:section:kpis')).toBeNull()
  })
  test('aeoSectionViewKey and aeoSectionPrefix build the stored shape', async () => {
    const { aeoSectionViewKey, aeoSectionPrefix } = await import('./aeo-sections')
    expect(aeoSectionViewKey('peec-ai:content-impact', 'momentum')).toBe('peec-ai:content-impact:section:momentum')
    expect(aeoSectionPrefix('peec-ai')).toBe('peec-ai:section:')
  })
})
