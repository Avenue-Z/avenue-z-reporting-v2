import { beforeEach, describe, expect, test, vi } from 'vitest'
// Pure cores live in lib/report-sections/mutations.ts, imported by the
// `'use server'` action file report-sections.ts. Testing them there keeps this
// unit test free of the DB client / Next.js runtime (a `'use server'` module may
// only export async functions, so the cores can't live in the action file).
import { applyPinVersion, applyUnfreeze, computeFreeze, computePromotion } from '@/lib/report-sections/mutations'
import type { SectionTemplate } from '@/lib/report-sections/types'
import type { ResolvedPart } from '@/lib/report-sections/types'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'

const T: SectionTemplate = {
  order: [{ id: 'a', version: 1 }, { id: 'b', version: 1 }],
  labels: { a: 'A', b: 'B' },
  thresholds: {},
}

describe('applyPinVersion', () => {
  test('sets a version pin for the section, preserving other sections', () => {
    const c = applyPinVersion({ other: {} }, 'peec-ai', 'b', 2)
    expect(c['peec-ai'].versions).toEqual({ b: 2 })
    expect(c.other).toBeDefined()
  })
})

describe('computeFreeze', () => {
  test('materializes the resolved composition into a snapshot', () => {
    const snap = computeFreeze(T, { versions: { b: 2 } })
    expect(snap.order).toEqual([{ id: 'a', version: 1 }, { id: 'b', version: 2 }])
    expect(snap.labels).toEqual({ a: 'A', b: 'B' })
  })
})

describe('applyUnfreeze', () => {
  test('removes frozen but retains other diffs', () => {
    const c = applyUnfreeze({ 'peec-ai': { frozen: { order: [], labels: {}, thresholds: {} }, hidden: ['a'] } }, 'peec-ai')
    expect(c['peec-ai'].frozen).toBeUndefined()
    expect(c['peec-ai'].hidden).toEqual(['a'])
  })
})

const sourceResolved: ResolvedPart[] = [
  { id: 'a', version: 1, label: 'A' },
  { id: 'b', version: 2, label: 'B-experimental' },
]

describe('computePromotion', () => {
  test('promotes version pin only by default (labels untouched)', () => {
    const next = computePromotion(T, sourceResolved, ['b'], {})
    expect(next.order.find((p) => p.id === 'b')!.version).toBe(2)
    expect(next.labels.b).toBe('B') // NOT 'B-experimental'
  })
  test('opts.labels lifts the source label too', () => {
    const next = computePromotion(T, sourceResolved, ['b'], { labels: true })
    expect(next.labels.b).toBe('B-experimental')
  })
  test('allows a backward move', () => {
    const src: ResolvedPart[] = [{ id: 'b', version: 1, label: 'B' }]
    const from: SectionTemplate = { order: [{ id: 'b', version: 3 }], labels: {}, thresholds: {} }
    expect(computePromotion(from, src, ['b'], {}).order[0].version).toBe(1)
  })
  test('ignores partIds not present in the source resolution', () => {
    const next = computePromotion(T, sourceResolved, ['zzz'], {})
    expect(next).toEqual(T)
  })
})

import { freezeViolations, mergePreservingSharedParts, promotionViolations, validateSectionOverride } from '@/lib/report-sections/mutations'
import type { PartRegistry } from '@/lib/report-sections/types'

const reg: PartRegistry<unknown> = {
  a: { 1: { id: 'a', version: 1, published: true, defaultLabel: 'A', render: () => null } },
}

const pubReg: PartRegistry<unknown> = {
  a: { 1: { id: 'a', version: 1, published: true, defaultLabel: 'A', render: () => null } },
  b: {
    1: { id: 'b', version: 1, published: true, defaultLabel: 'B', render: () => null },
    2: { id: 'b', version: 2, published: false, defaultLabel: 'B-dev', render: () => null },
  },
}

describe('freezeViolations', () => {
  test('returns non-empty when override pins to an unpublished version', () => {
    // T has a@v1 (published) and b@v1 (published); override bumps b to v2 (unpublished)
    const vs = freezeViolations(T, { versions: { b: 2 } }, pubReg)
    expect(vs.length).toBeGreaterThan(0)
    expect(vs[0]).toMatch(/b@2/)
  })
  test('returns [] when all resolved versions are published', () => {
    const vs = freezeViolations(T, { versions: { b: 1 } }, pubReg)
    expect(vs).toEqual([])
  })
  test('returns [] with no override (template defaults are published)', () => {
    expect(freezeViolations(T, undefined, pubReg)).toEqual([])
  })
})

describe('promotionViolations', () => {
  test('returns non-empty when the computed template contains an unpublished pin', () => {
    const unpubTemplate: SectionTemplate = {
      order: [{ id: 'a', version: 1 }, { id: 'b', version: 2 }],
      labels: {},
      thresholds: {},
    }
    const vs = promotionViolations(unpubTemplate, pubReg)
    expect(vs.length).toBeGreaterThan(0)
    expect(vs[0]).toMatch(/b@2/)
  })
  test('returns [] when all pins in the computed template are published', () => {
    const pubTemplate: SectionTemplate = {
      order: [{ id: 'a', version: 1 }, { id: 'b', version: 1 }],
      labels: {},
      thresholds: {},
    }
    expect(promotionViolations(pubTemplate, pubReg)).toEqual([])
  })
})

describe('validateSectionOverride', () => {
  test('rejects an override that re-adds a template id via extraParts', () => {
    expect(() =>
      validateSectionOverride('peec-ai', { extraParts: [{ id: 'a', version: 1 }] }, { 'peec-ai': reg }, ['a']),
    ).toThrow(/extraParts/)
  })
  test('accepts a clean hide/order override', () => {
    expect(validateSectionOverride('peec-ai', { hidden: ['a'] }, { 'peec-ai': reg }, ['a'])['peec-ai'].hidden).toEqual(
      ['a'],
    )
  })
})

describe('mergePreservingSharedParts', () => {
  test('preserves a prior sharedParts opt-in when the new payload omits it', () => {
    const prev = { sharedParts: [{ id: 'commentary', version: 1 }] }
    const next = { versions: { x: 2 } } // body-only edit, no sharedParts
    expect(mergePreservingSharedParts(prev, next).sharedParts).toEqual([{ id: 'commentary', version: 1 }])
  })
  test('an explicit sharedParts in the new payload wins', () => {
    const prev = { sharedParts: [{ id: 'commentary', version: 1 }] }
    const next = { sharedParts: [] as { id: string; version: number }[] }
    expect(mergePreservingSharedParts(prev, next).sharedParts).toEqual([])
  })
  test('no prior and none in payload → no sharedParts key added', () => {
    expect(mergePreservingSharedParts(undefined, { versions: {} }).sharedParts).toBeUndefined()
  })
  test('carries prev.kpis and never takes kpis from next', () => {
    expect(mergePreservingSharedParts({ kpis: ['visibility'] }, { hidden: [] }).kpis).toEqual(['visibility'])
    const sneaky = { hidden: [], kpis: ['ai-leads'] } as unknown as Parameters<typeof mergePreservingSharedParts>[1]
    expect(mergePreservingSharedParts({ kpis: ['visibility'] }, sneaky).kpis).toEqual(['visibility'])
    expect('kpis' in mergePreservingSharedParts({}, sneaky)).toBe(false)
  })
  test('no prev.kpis → no kpis key', () => {
    expect('kpis' in mergePreservingSharedParts({}, { hidden: [] })).toBe(false)
  })
})

// ---- Server-action guards (clientVisible) ----
const h = vi.hoisted(() => ({
  session: null as null | { user: { role: string; clientSlug: string | null; email?: string } },
  cfg: {} as Record<string, unknown>,
  set: vi.fn(),
}))
vi.mock('next/cache', async (orig) => ({ ...(await orig<object>()), updateTag: vi.fn() }))
vi.mock('@/auth', () => ({ auth: async () => h.session }))
vi.mock('@/lib/db/client', () => ({
  db: { update: () => ({ set: (v: unknown) => { h.set(v); return { where: async () => undefined } } }) },
}))
vi.mock('@/lib/db/queries', () => ({
  getClientBySlug: async () => ({ slug: 'acme', reportSectionConfig: h.cfg }),
  getSectionTemplate: async () => null,
}))

import { saveReportSectionConfig, setClientHidden, setClientVisible } from './report-sections'

// persist() writes an SQL expression (the stored designFrom wins, see report-sections.persist.test.ts); its bound
// parameter is the config the writer sent.
const sent = () =>
  JSON.parse(new PgDialect().sqlToQuery(h.set.mock.calls[0][0].reportSectionConfig as SQL).params[0] as string)

const VK = 'peec-ai:content-impact'
const asRole = (role: string, clientSlug: string | null = null) => {
  h.session = { user: { role, clientSlug } }
}

describe('clientVisible guards', () => {
  beforeEach(() => {
    h.set.mockClear()
    h.cfg = {}
    asRole('INTERNAL_ADMIN')
  })

  test('saveReportSectionConfig rejects clientVisible in body', async () => {
    asRole('CLIENT_ADMIN', 'acme')
    const r = await saveReportSectionConfig('acme', VK, { clientVisible: ['prompt-gaps'] })
    expect(r).toEqual({ ok: false, error: 'clientVisible is set with setClientVisible' })
    expect(h.set).not.toHaveBeenCalled()
  })

  test('a commentary-only save keeps an existing clientVisible', async () => {
    h.cfg = { [VK]: { clientVisible: ['prompt-gaps'] } }
    const r = await saveReportSectionConfig('acme', VK, { sharedParts: [] })
    expect(r.ok).toBe(true)
    const saved = sent()
    expect(saved[VK].clientVisible).toEqual(['prompt-gaps'])
  })

  test.each(['INTERNAL_ANALYST', 'CLIENT_ADMIN'])('setClientVisible forbidden for %s', async (role) => {
    asRole(role, 'acme')
    const r = await setClientVisible('acme', VK, 'prompt-gaps', true)
    expect(r).toEqual({ ok: false, error: 'forbidden' })
    expect(h.set).not.toHaveBeenCalled()
  })

  test('setClientVisible rejects unknown blockId', async () => {
    const r = await setClientVisible('acme', VK, 'nope', true)
    expect(r.ok).toBe(false)
    expect(h.set).not.toHaveBeenCalled()
  })

  test('setClientVisible rejects a non-boolean visible (H1)', async () => {
    for (const v of ['true', 1, null, undefined] as unknown[]) {
      const r = await setClientVisible('acme', VK, 'prompt-gaps', v as boolean)
      expect(r).toEqual({ ok: false, error: 'invalid' })
    }
    expect(h.set).not.toHaveBeenCalled()
  })

  test('setClientVisible requires the block\'s own viewKey (H1)', async () => {
    const r = await setClientVisible('acme', 'peec-ai:pr-influence', 'prompt-gaps', true)
    expect(r).toEqual({ ok: false, error: 'invalid' })
    expect(h.set).not.toHaveBeenCalled()
  })

  test('setClientVisible persists for INTERNAL_ADMIN', async () => {
    const r = await setClientVisible('acme', VK, 'prompt-gaps', true)
    expect(r.ok).toBe(true)
    expect(sent()[VK].clientVisible).toEqual(['prompt-gaps'])
  })
})

describe('setClientHidden', () => {
  beforeEach(() => {
    h.set.mockClear()
    h.cfg = {}
    asRole('INTERNAL_ANALYST')
  })

  test.each(['INTERNAL_ADMIN', 'INTERNAL_ANALYST'])('%s hides the section and shows it again', async (role) => {
    asRole(role)
    expect(await setClientHidden('acme', VK, 'crawlers', true)).toEqual({ ok: true })
    expect(sent()[VK].clientHidden).toEqual(['crawlers'])
    h.set.mockClear()
    h.cfg = { [VK]: { clientHidden: ['crawlers'], clientVisible: ['prompt-gaps'] } }
    expect(await setClientHidden('acme', VK, 'crawlers', false)).toEqual({ ok: true })
    expect(sent()[VK]).toEqual({ clientHidden: [], clientVisible: ['prompt-gaps'] })
  })

  test.each(['CLIENT_ADMIN', 'CLIENT_VIEWER', ''])('forbidden for the role "%s", on their own client too', async (role) => {
    asRole(role, 'acme')
    expect(await setClientHidden('acme', VK, 'crawlers', false)).toEqual({ ok: false, error: 'forbidden' })
    expect(h.set).not.toHaveBeenCalled()
  })

  test('signed out is refused', async () => {
    h.session = null
    expect(await setClientHidden('acme', VK, 'crawlers', true)).toEqual({ ok: false, error: 'unauthenticated' })
    expect(h.set).not.toHaveBeenCalled()
  })

  // A server action takes whatever the wire sends.
  test.each([
    ['an unknown block', VK, 'nope', true],
    ['a name every object has', VK, 'constructor', true],
    ['Prompt gaps, which has its own switch for admins only', VK, 'prompt-gaps', false],
    ['another tab', 'peec-ai:pr-influence', 'crawlers', true],
    ['a value that is not a boolean', VK, 'crawlers', 'false' as unknown as boolean],
  ])('refuses %s', async (_what, viewKey, blockId, hidden) => {
    expect((await setClientHidden('acme', viewKey, blockId, hidden)).ok).toBe(false)
    expect(h.set).not.toHaveBeenCalled()
  })

  test('an analyst still cannot open Prompt gaps, nor a client admin undo the hiding with a settings save', async () => {
    expect(await setClientVisible('acme', VK, 'prompt-gaps', true)).toEqual({ ok: false, error: 'forbidden' })
    expect((await setClientVisible('acme', VK, 'crawlers', true)).ok).toBe(false)
    asRole('CLIENT_ADMIN', 'acme')
    h.cfg = { [VK]: { clientHidden: ['crawlers'] } }
    expect(await saveReportSectionConfig('acme', VK, { clientHidden: [] })).toEqual({ ok: false, error: 'clientHidden is set with setClientHidden' })
    expect(h.set).not.toHaveBeenCalled()
    expect((await saveReportSectionConfig('acme', VK, { sharedParts: [] })).ok).toBe(true)
    expect(sent()[VK].clientHidden).toEqual(['crawlers'])
  })
})

describe('the kpis guards', () => {
  beforeEach(() => {
    h.set.mockClear()
    h.cfg = {}
    asRole('INTERNAL_ADMIN')
  })

  test('saveReportSectionConfig rejects kpis in body', async () => {
    asRole('CLIENT_ADMIN', 'acme')
    const r = await saveReportSectionConfig('acme', 'peec-ai', { kpis: ['visibility'] })
    expect(r).toEqual({ ok: false, error: 'kpis is set with setAeoKpis' })
    expect(h.set).not.toHaveBeenCalled()
  })

  test('saveReportSectionConfig preserves kpis', async () => {
    h.cfg = { 'peec-ai': { kpis: ['ai-leads'] } }
    asRole('CLIENT_ADMIN', 'acme')
    const r = await saveReportSectionConfig('acme', 'peec-ai', { hidden: [] })
    expect(r.ok).toBe(true)
    expect(sent()['peec-ai'].kpis).toEqual(['ai-leads'])
  })

  test('saveReportSectionConfig keeps both kpis and clientVisible, and an empty kpis list is still refused', async () => {
    h.cfg = { 'peec-ai': { kpis: ['ai-leads'], clientVisible: ['prompt-gaps'] } }
    asRole('CLIENT_ADMIN', 'acme')
    expect(await saveReportSectionConfig('acme', 'peec-ai', { kpis: [] })).toEqual({ ok: false, error: 'kpis is set with setAeoKpis' })
    expect(h.set).not.toHaveBeenCalled()
    expect((await saveReportSectionConfig('acme', 'peec-ai', { hidden: ['footer'] })).ok).toBe(true)
    const saved = sent()['peec-ai']
    expect(saved.kpis).toEqual(['ai-leads'])
    expect(saved.clientVisible).toEqual(['prompt-gaps'])
    expect(saved.hidden).toEqual(['footer'])
  })
})

describe('the designFrom guards', () => {
  beforeEach(() => {
    h.set.mockClear()
    h.cfg = {}
    asRole('CLIENT_ADMIN', 'acme')
  })

  test('saveReportSectionConfig rejects designFrom in body', async () => {
    expect(await saveReportSectionConfig('acme', 'peec-ai', { designFrom: '2020-01' })).toEqual({
      ok: false,
      error: 'designFrom is set with scripts/set-aeo-design-from.ts',
    })
    expect(h.set).not.toHaveBeenCalled()
  })

  test('saveReportSectionConfig preserves designFrom', async () => {
    h.cfg = { 'peec-ai': { designFrom: '2026-12' } }
    expect((await saveReportSectionConfig('acme', 'peec-ai', { hidden: ['footer'] })).ok).toBe(true)
    expect(sent()['peec-ai'].designFrom).toBe('2026-12')
  })
})

// The new Overview's template lives in code (AEO_OVERVIEW_V2_TEMPLATE), not in section_templates, so a 'peec-ai:v2' save
// must check extraParts against it: a part the template already has is re-versioned with `versions`, never added twice.
describe('peec-ai:v2 saves', () => {
  beforeEach(() => {
    h.set.mockClear()
    h.cfg = {}
    asRole('CLIENT_ADMIN', 'acme')
  })

  test('an extraParts pin of a part the v2 template already has is refused', async () => {
    expect(await saveReportSectionConfig('acme', 'peec-ai:v2', { extraParts: [{ id: 'kpi-cards', version: 2 }] })).toEqual({
      ok: false,
      error: 'extraParts id "kpi-cards" already in template — use versions to re-version',
    })
    expect(h.set).not.toHaveBeenCalled()
  })

  test('a part outside the v2 template can be added, and hidden saves under its own key', async () => {
    expect((await saveReportSectionConfig('acme', 'peec-ai:v2', { extraParts: [{ id: 'winners-losers', version: 1 }], hidden: ['footer'] })).ok).toBe(true)
    const saved = sent()
    expect(saved['peec-ai:v2']).toMatchObject({ extraParts: [{ id: 'winners-losers', version: 1 }], hidden: ['footer'] })
    expect(saved['peec-ai']).toBeUndefined()
  })
})
