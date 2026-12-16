import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'
import { auth } from '@/auth'
import type { OrganicSocialCtx } from './ctx'

// @/auth is stubbed globally in vitest.setup.ts (index.tsx -> parts registry -> top-content
// display -> DataTable -> next-auth landmine); no per-file @/auth mock needed here.
vi.mock('@/lib/organic-social/headlines', () => import('./parts/__mocks__/headlines'))
vi.mock('@/lib/organic-social/trends', () => import('./parts/__mocks__/trends'))
vi.mock('@/lib/organic-social/top-content', () => import('./parts/__mocks__/top-content'))
// The AEO tab's own section is tested on its own (aeo-informed/section.test.tsx); here only what the body hands it.
vi.mock('./aeo-informed/section', () => ({ AeoInformedSection: function AeoInformedSection() { return null } }))

// The two DB lookups the thin view awaits. Spread the real module so any transitive
// importer keeps its other exports; override only these two so we can make them throw.
// vi.hoisted: the mock factory is hoisted above the file, so the fns must be too.
const { getSectionTemplate, getClientBySlug } = vi.hoisted(() => ({
  getSectionTemplate: vi.fn(),
  getClientBySlug: vi.fn(),
}))
vi.mock('@/lib/db/queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/queries')>()),
  getSectionTemplate,
  getClientBySlug,
}))

import { OrganicSocialReport, OrganicSocialBody } from './index'
import { AeoInformedSection } from './aeo-informed/section'
import type { ReactElement } from 'react'
import { buildOrganicSocialCtx } from './ctx'
import { elementTree } from '@/lib/test-utils/element-tree'
import kit from './design/kit.module.css'

const ctx = buildOrganicSocialCtx({ clientSlug: 'renaissance', channel: null })

// R1 #6: the outer report is synchronous so the section skeletons paint before the template
// resolves. The template/config resolution + resilience now lives in the async OrganicSocialBody.
test('the outer report is synchronous — first paint is not gated on the DB template lookup', () => {
  const el = OrganicSocialReport({ clientSlug: 'renaissance' })
  expect(el).toBeTruthy()
  expect(el).not.toHaveProperty('then') // a React element, not a promise
})

test('OrganicSocialBody: a template/config lookup failure degrades to the code template (does NOT blank the section) and logs a signal', async () => {
  getSectionTemplate.mockRejectedValue(new Error('DB down'))
  getClientBySlug.mockRejectedValue(new Error('DB down'))
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  // Before the defensive resolution this await rejected, taking the entire Organic Social
  // section to the route error boundary. It must now resolve so each part renders behind its
  // own Suspense/safe() boundary — and the silent degrade must leave a signal in the log.
  await expect(OrganicSocialBody({ ctx })).resolves.toBeTruthy()
  expect(err).toHaveBeenCalledWith(expect.stringContaining('template/config lookup failed'), expect.any(Error))
  err.mockRestore()
})

test('OrganicSocialBody: happy path resolves with no DB row (code-template fallback) and a present client config', async () => {
  getSectionTemplate.mockResolvedValue(null) // no seeded row yet (M4) -> code template
  getClientBySlug.mockResolvedValue({ reportSectionConfig: {} })
  await expect(OrganicSocialBody({ ctx })).resolves.toBeTruthy()
})

/** Depth-first find of the first element whose component type has the given name. */
function findByName(node: unknown, name: string): { props: Record<string, unknown> } | null {
  if (!node || typeof node !== 'object') return null
  const el = node as { type?: { name?: string }; props?: { children?: unknown } }
  if (typeof el.type === 'function' && el.type.name === name) return el as never
  const kids = el.props?.children
  const arr = Array.isArray(kids) ? kids : kids != null ? [kids] : []
  for (const k of arr) {
    const found = findByName(k, name)
    if (found) return found
  }
  return null
}

test('Overview commentary is keyed to the whole section', () => {
  const el = OrganicSocialReport({ clientSlug: 'renaissance', channel: null })
  const header = findByName(el, 'SharedPartsHeader')
  expect(header?.props.viewKey).toBe('organic-social')
})

test('a platform subpage keys commentary per channel while opting in via the base config', () => {
  const el = OrganicSocialReport({ clientSlug: 'renaissance', channel: 'INSTAGRAM' })
  const header = findByName(el, 'SharedPartsHeader')
  expect(header?.props.viewKey).toBe('organic-social:instagram')
  expect(header?.props.configKey).toBe('organic-social')
})

test('the AEO Informed Social tab keys its Insights to its own view, opting in via the base config', () => {
  const el = OrganicSocialReport({ clientSlug: 'renaissance', channel: null, view: 'aeo-informed' })
  const headers: { props: { viewKey: string; configKey: string } }[] = []
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return
    const e = n as { type?: unknown; props?: { children?: unknown } }
    if (typeof e.type === 'function' && (e.type as { name: string }).name === 'SharedPartsHeader') headers.push(e as never)
    const kids = e.props?.children
    for (const k of Array.isArray(kids) ? kids : [kids]) walk(k)
  }
  walk(el)
  expect(headers.map((h) => [h.props.viewKey, h.props.configKey])).toEqual([['organic-social:aeo-informed', 'organic-social'], ['organic-social:aeo-informed', 'organic-social']])
})

describe('the AEO Informed Social view (plan Task 9)', () => {
  const OCT = 'custom:2026-10-01,2026-10-31'
  afterEach(() => vi.mocked(auth).mockReset())
  test('the body hands its own section the served range, the range, the min, the role and the deadline, and reads no template', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { role: 'INTERNAL_ADMIN' } } as never)
    getSectionTemplate.mockReset()
    getClientBySlug.mockResolvedValue({ slug: 'renaissance', dashSocialConfig: { brandId: 1 } })
    const ctx = buildOrganicSocialCtx({ clientSlug: 'renaissance', channel: null, view: 'aeo-informed', dateRange: OCT })
    const out = await OrganicSocialBody({ ctx, aeo: { range: 'ytd', min: 3, deadlineMs: 120_000 } }) as ReactElement
    expect(out.type).toBe(AeoInformedSection)
    expect(out.props).toEqual({
      clientSlug: 'renaissance', servedRange: OCT, aeo: 'ytd', aeoMin: 3, role: 'INTERNAL_ADMIN', deadlineMs: 120_000, monthKey: null,
      // Feedback 2026-12-01 (spec 2026-12-01-aeo-tab-1201-feedback.md, section 4.5): the viewer, for the graph boxes and notes.
      viewer: { role: 'INTERNAL_ADMIN', email: null, preview: false, exporting: false },
    })
    expect(getSectionTemplate).not.toHaveBeenCalled()
  })
  test('with no AEO settings handed in, the body uses Month, min 2 and the page\'s 120 s', async () => {
    getClientBySlug.mockResolvedValue({ slug: 'renaissance', dashSocialConfig: { brandId: 1 } })
    const out = await OrganicSocialBody({ ctx: buildOrganicSocialCtx({ clientSlug: 'renaissance', channel: null, view: 'aeo-informed', dateRange: OCT }) }) as ReactElement
    expect(out.props).toMatchObject({ aeo: 'month', aeoMin: 2, deadlineMs: 120_000 })
  })
  test('the report hands the body the AEO settings only on the AEO tab; every other tab\'s body gets exactly its ctx', () => {
    const aeo = findByName(OrganicSocialReport({ clientSlug: 'renaissance', channel: null, view: 'aeo-informed', aeo: 'all', aeoMin: 4, aeoDeadlineMs: 30_000 }), 'OrganicSocialBody')
    expect(aeo?.props.aeo).toEqual({ range: 'all', min: 4, deadlineMs: 30_000 })
    for (const other of [{ channel: null }, { channel: 'INSTAGRAM' as const }, { channel: null, view: 'influencer' as const }]) {
      const body = findByName(OrganicSocialReport({ clientSlug: 'renaissance', aeo: 'ytd', aeoMin: 3, ...other }), 'OrganicSocialBody')
      expect(Object.keys(body?.props ?? {})).toEqual(['ctx'])
    }
  })
})

// Feedback 2026-12-01 (spec 2026-12-01-aeo-tab-1201-feedback.md, section 4.5): the AEO section gets the viewer, as the parts' boxes do.
describe('the AEO viewer', () => {
  const OCT = 'custom:2026-10-01,2026-10-31'
  const aeoCtx = () => buildOrganicSocialCtx({ clientSlug: 'renaissance', channel: null, view: 'aeo-informed', dateRange: OCT })
  afterEach(() => vi.mocked(auth).mockReset())
  test('staff: their role and email', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { role: 'INTERNAL_ADMIN', email: 'a@avenuez.com' } } as never)
    getClientBySlug.mockResolvedValue({ slug: 'renaissance', dashSocialConfig: { brandId: 1 } })
    const out = await OrganicSocialBody({ ctx: aeoCtx() }) as ReactElement<{ viewer: unknown }>
    expect(out.props.viewer).toEqual({ role: 'INTERNAL_ADMIN', email: 'a@avenuez.com', preview: false, exporting: false })
  })
  test('Preview as client: no email, preview on', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { role: 'INTERNAL_ADMIN', email: 'a@avenuez.com' } } as never)
    getClientBySlug.mockResolvedValue({ slug: 'renaissance', dashSocialConfig: { brandId: 1 } })
    const out = await OrganicSocialBody({ ctx: aeoCtx(), preview: true }) as ReactElement<{ viewer: unknown }>
    expect(out.props.viewer).toEqual({ role: 'INTERNAL_ADMIN', email: null, preview: true, exporting: false })
  })
  test('the PDF export: exporting on, which beats preview, and no email', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { role: 'INTERNAL_ADMIN', email: 'a@avenuez.com' } } as never)
    getClientBySlug.mockResolvedValue({ slug: 'renaissance', dashSocialConfig: { brandId: 1 } })
    const out = await OrganicSocialBody({ ctx: aeoCtx(), aeo: { range: 'month', min: 2, deadlineMs: 30_000, exporting: true }, preview: true }) as ReactElement<{ viewer: unknown }>
    expect(out.props.viewer).toEqual({ role: 'INTERNAL_ADMIN', email: null, preview: false, exporting: true })
  })
  test('the report hands exporting to the AEO body only when asked', () => {
    const on = findByName(OrganicSocialReport({ clientSlug: 'renaissance', channel: null, view: 'aeo-informed', exporting: true }), 'OrganicSocialBody')
    expect(on?.props.aeo).toEqual({ range: 'month', min: 2, deadlineMs: 120_000, exporting: true })
    const off = findByName(OrganicSocialReport({ clientSlug: 'renaissance', channel: null, view: 'aeo-informed' }), 'OrganicSocialBody')
    expect(off?.props.aeo).toEqual({ range: 'month', min: 2, deadlineMs: 120_000 })
  })
})

// The last look fixes, L5: "Preview as client" on every Organic Social tab.
describe('preview as client', () => {
  afterEach(() => vi.mocked(auth).mockReset())
  test('every non-Social-Listening tab gets the toggle row, and with the flag the body and both boxes get preview', () => {
    for (const other of [{ channel: null }, { channel: 'INSTAGRAM' as const }, { channel: null, view: 'influencer' as const }, { channel: null, view: 'aeo-informed' as const }]) {
      const off = OrganicSocialReport({ clientSlug: 'c', ...other })
      expect(findByName(off, 'PreviewToggleRow')?.props).toEqual({ on: false })
      const on = OrganicSocialReport({ clientSlug: 'c', slPreview: true, ...other })
      expect(findByName(on, 'PreviewToggleRow')?.props).toEqual({ on: true })
      expect(findByName(on, 'OrganicSocialBody')?.props.preview).toBe(true)
      const headers = findAllByName(on, 'SharedPartsHeader')
      expect(headers.length).toBe(2)
      for (const h of headers) expect(h.props.preview).toBe(true)
      for (const h of findAllByName(off, 'SharedPartsHeader')) expect('preview' in h.props).toBe(false)
    }
  })
  test('in a preview, staff\'s parts get a client role and no email; the month is still staff\'s', async () => {
    const OPTED = { slug: 'c', dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' } }, reportSectionConfig: {} }
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-20T14:00:00Z'))
    const seen: OrganicSocialCtx[] = []
    const registry = await import('@/lib/report-sections/registry')
    const spy = vi.spyOn(registry, 'lookup').mockReturnValue({ render: (c: OrganicSocialCtx) => { seen.push(c); return null } } as never)
    try {
    getSectionTemplate.mockResolvedValue(null)
    getClientBySlug.mockResolvedValue(OPTED)
    vi.mocked(auth).mockResolvedValue({ user: { role: 'INTERNAL_ADMIN', email: 'writer@avenuez.com' } } as never)
    const ctxOf = (dateRange: string) => buildOrganicSocialCtx({ clientSlug: 'c', channel: 'INSTAGRAM', dateRange, compareRange: 'previous_year' })
    await OrganicSocialBody({ ctx: ctxOf('custom:2026-10-01,2026-10-19'), preview: true })
    expect(seen.length).toBeGreaterThan(0)
    for (const c of seen) {
      expect(c.role).toBe('CLIENT_VIEWER')
      expect(c.email).toBeUndefined()
      // Staff may open the live month; a client would have been sent back to September.
      expect(c.dateRange).toBe('custom:2026-10-01,2026-10-19')
    }
    seen.length = 0
    vi.mocked(auth).mockResolvedValue({ user: { role: 'CLIENT_VIEWER', email: 'c@client.test' } } as never)
    await OrganicSocialBody({ ctx: ctxOf('custom:2026-09-01,2026-09-30'), preview: true })
    for (const c of seen) { expect(c.role).toBe('CLIENT_VIEWER'); expect(c.email).toBe('c@client.test') }
    } finally { spy.mockRestore(); vi.useRealTimers() }
  })
})

// Pre-change record for locked months (spec section 8): for a client without reportingMonths the
// section's OUTPUT (every part and the ctx it receives) is unchanged, on the happy path and when
// BOTH lookups fail. Extends the truthy-only test above.
test('OrganicSocialBody output is unchanged for a client without reportingMonths', async () => {
  const base = buildOrganicSocialCtx({ clientSlug: 'renaissance', channel: 'INSTAGRAM', dateRange: 'last_month', compareRange: 'previous_period' })
  getSectionTemplate.mockResolvedValue(null)
  getClientBySlug.mockResolvedValue({ slug: 'renaissance', dashSocialConfig: { brandId: 1 }, reportSectionConfig: {} })
  const happy = elementTree(await OrganicSocialBody({ ctx: base }))
  const overview = elementTree(await OrganicSocialBody({ ctx }))
  getSectionTemplate.mockRejectedValue(new Error('DB down'))
  getClientBySlug.mockRejectedValue(new Error('DB down'))
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  const bothFail = elementTree(await OrganicSocialBody({ ctx: base }))
  err.mockRestore()
  expect({ happy, overview, bothFail }).toMatchSnapshot()
})

describe('locked months in the section', () => {
  const OPTED = { slug: 'c', dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' } }, reportSectionConfig: {} }
  const SEP = 'custom:2026-09-01,2026-09-30'
  const LIVE = 'custom:2026-10-01,2026-10-19'
  let seen: OrganicSocialCtx[] = []
  let restoreLookup: () => void = () => {}
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-20T14:00:00Z'))
    seen = []
    const registry = await import('@/lib/report-sections/registry')
    const spy = vi.spyOn(registry, 'lookup').mockReturnValue({ render: (c: OrganicSocialCtx) => { seen.push(c); return null } } as never)
    restoreLookup = () => spy.mockRestore()
    getSectionTemplate.mockResolvedValue(null)
  })
  afterEach(() => { restoreLookup(); vi.useRealTimers(); vi.mocked(auth).mockReset(); vi.restoreAllMocks() })
  const as = (role: string) => vi.mocked(auth).mockResolvedValue({ user: { role } } as never)
  const ctxFor = (dateRange: string) => buildOrganicSocialCtx({ clientSlug: 'c', channel: 'INSTAGRAM', dateRange, compareRange: 'previous_year' })
  // Recorded on dev 5c325dd4 before the last look fixes (plan 2026-11-26, Task 0): on an old-look month the body is
  // byte-identical for staff and a client, with designFrom set (November) and without one. The fixes add markup only
  // under the kit and swap roles only in a preview, so this must never change.
  test('old-look month: the body is unchanged for staff and a client, with and without designFrom (pinned before the last look fixes)', async () => {
    restoreLookup()
    getSectionTemplate.mockResolvedValue(null)
    const withFrom = { ...OPTED, dashSocialConfig: { ...OPTED.dashSocialConfig, designFrom: '2026-11' } }
    const out: Record<string, unknown> = {}
    for (const [name, cfg] of [['designFrom 2026-11', withFrom], ['no designFrom', OPTED]] as const) {
      for (const role of ['INTERNAL_ADMIN', 'CLIENT_VIEWER']) {
        as(role); getClientBySlug.mockResolvedValue(cfg)
        out[`${name}, ${role}`] = elementTree(await OrganicSocialBody({ ctx: ctxFor(SEP) }))
      }
    }
    expect(out).toMatchSnapshot()
  })

  // The last look fixes, L2 (spec 2026-11-26): on a kit month the parts stack in one wrapper with the artifact's 40px gap
  // (index.html:115, kit .view); an old-look month keeps the bare fragment (pinned above).
  test('kit month: the parts sit in one wrapper with the 40px gap; old-look month: no wrapper', async () => {
    restoreLookup()
    getSectionTemplate.mockResolvedValue(null)
    as('INTERNAL_ADMIN')
    getClientBySlug.mockResolvedValue({ ...OPTED, dashSocialConfig: { ...OPTED.dashSocialConfig, designFrom: '2026-09' } })
    const kitTree = elementTree(await OrganicSocialBody({ ctx: ctxFor(SEP) })) as { type: unknown; props: { className?: string; children: unknown[] } }
    expect(kitTree.type).toBe('div')
    expect(kitTree.props.className).toBe(kit.parts)
    // L1: the kit month carries the glow's marker, first in the wrapper.
    expect(((kitTree.props.children as unknown[])[0] as { type: string }).type).toBe('GlowMark')
    expect((kitTree.props.children as unknown[]).flat().filter(Boolean).length).toBeGreaterThan(1)
    getClientBySlug.mockResolvedValue({ ...OPTED, dashSocialConfig: { ...OPTED.dashSocialConfig, designFrom: '2026-10' } })
    const oldTree = elementTree(await OrganicSocialBody({ ctx: ctxFor(SEP) })) as { props: { className?: string } }
    expect(oldTree.props.className).toBeUndefined()
  })

  test('on the AEO tab a client asking for the live month is served September, the locked month, like every other tab', async () => {
    as('CLIENT_VIEWER')
    getClientBySlug.mockResolvedValue(OPTED)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const out = await OrganicSocialBody({ ctx: buildOrganicSocialCtx({ clientSlug: 'c', channel: null, view: 'aeo-informed', dateRange: LIVE }), aeo: { range: 'month', min: 2, deadlineMs: 120_000 } }) as ReactElement
    expect(out.type).toBe(AeoInformedSection)
    expect(out.props).toMatchObject({ servedRange: SEP, role: 'CLIENT_VIEWER', monthKey: '2026-09' })
  })
  test('on the AEO tab a malformed designFrom is logged once, and the section still gets the served month', async () => {
    as('INTERNAL_ADMIN')
    getClientBySlug.mockResolvedValue({ ...OPTED, dashSocialConfig: { ...OPTED.dashSocialConfig, designFrom: '2026-13' } })
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const out = await OrganicSocialBody({ ctx: buildOrganicSocialCtx({ clientSlug: 'c', channel: null, view: 'aeo-informed', dateRange: SEP }), aeo: { range: 'month', min: 2, deadlineMs: 120_000 } }) as ReactElement
    expect(out.props).toMatchObject({ servedRange: SEP, monthKey: '2026-09' })
    expect(err.mock.calls).toEqual([['[organic-social] designFrom setting is invalid slug=c value="2026-13"']])
  })

  test('a client asking for the live month gets September and its comparison, logged once (edge 22)', async () => {
    as('CLIENT_VIEWER'); getClientBySlug.mockResolvedValue(OPTED)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await OrganicSocialBody({ ctx: ctxFor(LIVE) })
    expect(seen.length).toBeGreaterThan(0)
    for (const c of seen) expect([c.dateRange, c.compareRange]).toEqual([SEP, 'custom:2026-08-01,2026-08-31'])
    expect(warn).toHaveBeenCalledTimes(1)
  })

  test('the team with a stale preset gets the most recent finished month; nothing is logged', async () => {
    as('INTERNAL_ADMIN'); getClientBySlug.mockResolvedValue(OPTED)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await OrganicSocialBody({ ctx: ctxFor('last_30_days') })
    expect(seen.length).toBeGreaterThan(0)
    for (const c of seen) expect(c.dateRange).toBe(SEP)
    expect(warn).not.toHaveBeenCalled()
  })

  test('a template-lookup failure does not disable the lock (edge 2)', async () => {
    as('CLIENT_VIEWER'); getClientBySlug.mockResolvedValue(OPTED); getSectionTemplate.mockRejectedValue(new Error('DB down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await OrganicSocialBody({ ctx: ctxFor(LIVE) })
    expect(seen.length).toBeGreaterThan(0)
    for (const c of seen) expect(c.dateRange).toBe(SEP)
  })

  test('the lock read failing runs today\'s path (edge 3)', async () => {
    as('CLIENT_VIEWER'); getClientBySlug.mockRejectedValue(new Error('DB down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const ctx0 = ctxFor(LIVE)
    await OrganicSocialBody({ ctx: ctx0 })
    expect(seen.length).toBeGreaterThan(0)
    for (const c of seen) expect(c).toEqual({ ...ctx0, role: 'CLIENT_VIEWER' })
  })


  test('clientMonths: 1: a client deep link to August is served September, with no hidden-month log; the team keeps August', async () => {
    const one = { ...OPTED, dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08', clientMonths: 1 } } }
    const AUG = 'custom:2026-08-01,2026-08-31'
    as('CLIENT_VIEWER'); getClientBySlug.mockResolvedValue(one)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await OrganicSocialBody({ ctx: ctxFor(AUG) })
    expect(seen.length).toBeGreaterThan(0)
    for (const c of seen) expect(c.dateRange).toBe(SEP)
    expect(warn).not.toHaveBeenCalled()
    seen = []
    as('INTERNAL_ADMIN')
    await OrganicSocialBody({ ctx: ctxFor(AUG) })
    expect(seen.length).toBeGreaterThan(0)
    for (const c of seen) expect(c.dateRange).toBe(AUG)
  })

  test('no months: the one line and no parts', async () => {
    as('CLIENT_VIEWER')
    getClientBySlug.mockResolvedValue({ ...OPTED, dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2027-01' } } })
    const el = await OrganicSocialBody({ ctx: ctxFor('last_30_days') })
    expect(seen).toEqual([])
    expect(render(el).container.textContent).toBe('Your first report opens on Feb 12')
  })

  test('a malformed config is logged by slug and key (edge 6); the team keeps its month on a bad knob', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    as('CLIENT_VIEWER'); getClientBySlug.mockResolvedValue({ ...OPTED, dashSocialConfig: { brandId: 1, reportingMonths: null } })
    await OrganicSocialBody({ ctx: ctxFor('last_30_days') })
    expect(err).toHaveBeenCalledWith('[organic-social] reportingMonths setting is invalid slug=c key=reportingMonths')
    expect(seen).toEqual([])
    as('INTERNAL_ADMIN'); getClientBySlug.mockResolvedValue({ ...OPTED, dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08', opensOnDay: 3 } } })
    await OrganicSocialBody({ ctx: ctxFor('last_30_days') })
    expect(err).toHaveBeenLastCalledWith('[organic-social] reportingMonths setting is invalid slug=c key=opensOnDay')
    expect(seen.length).toBeGreaterThan(0)
    for (const c of seen) expect(c.dateRange).toBe(SEP)
  })

  test('a session read that fails means client rules', async () => {
    vi.mocked(auth).mockImplementation(() => { throw new Error('sync') })
    getClientBySlug.mockResolvedValue(OPTED)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await OrganicSocialBody({ ctx: ctxFor(LIVE) })
    expect(seen.length).toBeGreaterThan(0)
    for (const c of seen) expect(c.dateRange).toBe(SEP)
  })

  test('the viewer\'s email reaches the parts when the session has one', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { role: 'INTERNAL_ADMIN', email: 'writer@avenuez.com' } } as never)
    getClientBySlug.mockResolvedValue(OPTED)
    await OrganicSocialBody({ ctx: ctxFor(LIVE) })
    expect(seen.length).toBeGreaterThan(0)
    for (const c of seen) expect(c.email).toBe('writer@avenuez.com')
  })
})

// Renaissance after its staging write: the new parts live only under the platform key, so
// Overview keeps exactly today's parts. This pins the key split at index.tsx:61 with the exact planned config.
test("Renaissance's planned config: Overview asks for today's parts; a platform tab asks for YTD@3 and the v2 graphs", async () => {
  const registry = await import('@/lib/report-sections/registry')
  const asked: string[] = []
  const spy = vi.spyOn(registry, 'lookup').mockImplementation((_reg, id, version) => { asked.push(`${id}@${version}`); return { render: () => null } as never })
  getSectionTemplate.mockResolvedValue(null)
  getClientBySlug.mockResolvedValue({ slug: 'renaissance', dashSocialConfig: { brandId: 1, chartNotes: true }, reportSectionConfig: {
    'organic-social': { sharedParts: [{ id: 'commentary', version: 1 }] },
    'organic-social:platform': {
      versions: { 'follower-graph': 2, 'engagement-trend': 2 },
      extraParts: [{ id: 'ytd-review', version: 3 }],
      order: ['ytd-review', 'platform-headlines', 'follower-graph', 'engagement-trend', 'top-content'],
    },
  } })
  await OrganicSocialBody({ ctx })
  expect(asked).toEqual(['platform-headlines@1', 'engagement-trend@1', 'top-content@2'])
  asked.length = 0
  await OrganicSocialBody({ ctx: buildOrganicSocialCtx({ clientSlug: 'renaissance', channel: 'INSTAGRAM' }) })
  expect(asked).toEqual(['ytd-review@3', 'platform-headlines@1', 'follower-graph@2', 'engagement-trend@2', 'top-content@2'])
  spy.mockRestore()
})

function findAllByName(node: unknown, name: string, out: { props: Record<string, unknown> }[] = []) {
  if (!node || typeof node !== 'object') return out
  const el = node as { type?: { name?: string }; props?: { children?: unknown } }
  if (typeof el.type === 'function' && el.type.name === name) out.push(el as never)
  const kids = el.props?.children
  for (const k of Array.isArray(kids) ? kids : kids != null ? [kids] : []) findAllByName(k, name, out)
  return out
}

test('the section renders the top box before the body and the bottom box after it, both on the same keys', () => {
  const el = OrganicSocialReport({ clientSlug: 'client-a', channel: 'INSTAGRAM', dateRange: 'custom:2026-09-01,2026-09-30' })
  const headers = findAllByName(el, 'SharedPartsHeader')
  expect(headers.map((h) => [h.props.placement ?? 'top', h.props.viewKey, h.props.configKey, h.props.requestedRange])).toEqual([
    ['top', 'organic-social:instagram', 'organic-social', 'custom:2026-09-01,2026-09-30'],
    ['bottom', 'organic-social:instagram', 'organic-social', 'custom:2026-09-01,2026-09-30'],
  ])
  // The preview toggle row (the last look fixes, L5) comes first, in its own Suspense; then the top box, the body, the bottom box.
  const kids = (el as { props: { children: unknown[] } }).props.children
  expect(kids).toHaveLength(4)
  expect(findByName(kids[0], 'PreviewToggleRow')).not.toBeNull()
  expect(findByName(kids[1], 'SharedPartsHeader')?.props.placement).toBeUndefined()
  expect(findByName(kids[2], 'OrganicSocialBody')).not.toBeNull()
  expect(findByName(kids[3], 'SharedPartsHeader')?.props.placement).toBe('bottom')
})

test('the Influencer view keys both boxes to the influencer keys and composes the influencer template', async () => {
  const el = OrganicSocialReport({ clientSlug: 'client-a', channel: null, view: 'influencer' })
  const headers = findAllByName(el, 'SharedPartsHeader')
  expect(headers.map((h) => h.props.viewKey)).toEqual(['organic-social:influencer', 'organic-social:influencer'])
  const registry = await import('@/lib/report-sections/registry')
  const asked: string[] = []
  const spy = vi.spyOn(registry, 'lookup').mockImplementation((_reg, id, version) => { asked.push(`${id}@${version}`); return { render: () => null } as never })
  getSectionTemplate.mockResolvedValue(null)
  getClientBySlug.mockResolvedValue({ slug: 'client-a', dashSocialConfig: { brandId: 1 }, reportSectionConfig: {} })
  await OrganicSocialBody({ ctx: buildOrganicSocialCtx({ clientSlug: 'client-a', channel: null, view: 'influencer' }) })
  expect(asked).toEqual(['influencer-posts@1'])
  expect(getSectionTemplate).toHaveBeenCalledWith('organic-social:influencer')
  spy.mockRestore()
})

// In the PDF export a part with no export form of its own pages as one unbreakable block (parts/export-layout.ts);
// a part that lays out its own blocks is left untouched (Thomas, #332 round 2, item 2).
test('a part with no export form is wrapped as one export block; the others are not', async () => {
  const order = [{ id: 'platform-headlines', version: 1 }, { id: 'engagement-breakdown', version: 1 }, { id: 'top-content', version: 2 }]
  getSectionTemplate.mockResolvedValue({ order, labels: {}, thresholds: {} })
  getClientBySlug.mockResolvedValue({ slug: 'c', dashSocialConfig: { brandId: 1 }, reportSectionConfig: {} })
  const platform = buildOrganicSocialCtx({ clientSlug: 'c', channel: 'INSTAGRAM' }) // the breakdown renders on a platform tab only
  const el = (await OrganicSocialBody({ ctx: platform })) as { props: { children: ({ key: string; props: Record<string, unknown> } | null)[] } }
  const wrapped = Object.fromEntries(el.props.children.filter((c) => c != null).map((c) => [c.key, 'data-export-block' in c.props]))
  expect(wrapped).toEqual({ 'platform-headlines@1': false, 'engagement-breakdown@1': true, 'top-content@2': false })
})

// The YouTube tab's first month (spec 2026-12-14-youtube-tab-design.md 4.6): a served month before it shows the no data card
// and renders no part, so no Dash request is sent.
describe('the YouTube tab before its first month', () => {
  const YT = { slug: 'c', reportSectionConfig: {}, dashSocialConfig: { brandId: 1, channels: ['instagram', 'youtube'], reportingMonths: { firstMonth: '2026-08' }, designFrom: '2026-11', channelStartMonth: { youtube: '2026-11' } } }
  let seen: OrganicSocialCtx[] = []
  let restoreLookup: () => void = () => {}
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T14:00:00Z'))
    seen = []
    const registry = await import('@/lib/report-sections/registry')
    const spy = vi.spyOn(registry, 'lookup').mockReturnValue({ render: (c: OrganicSocialCtx) => { seen.push(c); return null } } as never)
    restoreLookup = () => spy.mockRestore()
    getSectionTemplate.mockResolvedValue(null)
    vi.mocked(auth).mockResolvedValue({ user: { role: 'INTERNAL_ADMIN' } } as never)
  })
  afterEach(() => { restoreLookup(); vi.useRealTimers(); vi.mocked(auth).mockReset(); vi.restoreAllMocks() })
  const ytCtx = (dateRange: string) => buildOrganicSocialCtx({ clientSlug: 'c', channel: 'YOUTUBE', dateRange, compareRange: 'previous_year' })

  test('October: the no data card says when YouTube starts, and no part renders', async () => {
    getClientBySlug.mockResolvedValue(YT)
    const out = await OrganicSocialBody({ ctx: ytCtx('custom:2026-10-01,2026-10-31') }) as ReactElement
    expect(findByName(out, 'NoData')?.props).toEqual({ message: 'YouTube reporting starts with November 2026.' })
    expect(seen).toEqual([])
  })
  test('November: the parts render on the served month', async () => {
    getClientBySlug.mockResolvedValue(YT)
    await OrganicSocialBody({ ctx: ytCtx('custom:2026-11-01,2026-11-30') })
    expect(seen.length).toBeGreaterThan(0)
    for (const c of seen) expect(c.dateRange).toBe('custom:2026-11-01,2026-11-30')
  })
  test('a malformed channelStartMonth is logged once with the slug, and designFrom decides', async () => {
    getClientBySlug.mockResolvedValue({ ...YT, dashSocialConfig: { ...YT.dashSocialConfig, channelStartMonth: { youtube: 'soon' } } })
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const out = await OrganicSocialBody({ ctx: ytCtx('custom:2026-10-01,2026-10-31') }) as ReactElement
    expect(findByName(out, 'NoData')?.props).toEqual({ message: 'YouTube reporting starts with November 2026.' })
    expect(err.mock.calls).toEqual([['[organic-social] channelStartMonth malformed slug=c']])
  })
  // The empty Year to Date slot left a second 40px gap above the tiles (seen on staging, 2026-12-15).
  test('YouTube gets no empty Year to Date slot; Instagram keeps its block', async () => {
    getSectionTemplate.mockResolvedValue({ order: [{ id: 'ytd-review', version: 5 }, { id: 'platform-headlines', version: 4 }, { id: 'top-content', version: 4 }], labels: {}, thresholds: {} })
    const asked = async (ctx: OrganicSocialCtx) => {
      getClientBySlug.mockResolvedValue(YT)
      const registry = await import('@/lib/report-sections/registry')
      vi.mocked(registry.lookup).mockClear()
      await OrganicSocialBody({ ctx })
      return vi.mocked(registry.lookup).mock.calls.map((c) => c[1])
    }
    const nov = 'custom:2026-11-01,2026-11-30'
    const youtube = await asked(ytCtx(nov))
    const instagram = await asked(buildOrganicSocialCtx({ clientSlug: 'c', channel: 'INSTAGRAM', dateRange: nov, compareRange: 'previous_year' }))
    expect(instagram).toContain('ytd-review')
    expect(youtube).toEqual(instagram.filter((id) => id !== 'ytd-review'))
  })
  test('another tab is untouched by channelStartMonth: Instagram in October renders its parts', async () => {
    getClientBySlug.mockResolvedValue(YT)
    await OrganicSocialBody({ ctx: buildOrganicSocialCtx({ clientSlug: 'c', channel: 'INSTAGRAM', dateRange: 'custom:2026-10-01,2026-10-31', compareRange: 'previous_year' }) })
    expect(seen.length).toBeGreaterThan(0)
  })
})
