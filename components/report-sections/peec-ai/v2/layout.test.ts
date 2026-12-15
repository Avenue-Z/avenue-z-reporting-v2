import { beforeEach, expect, test, vi } from 'vitest'

/**
 * PR 532 round 2: the staging recipe turns a client on to v2 only through its report_section_config['peec-ai']
 * override, so resolveAeoOverviewLayout must read it. The map stand-in names a version no template part has, so
 * only the override can make the layout v2.
 */
const { getSectionTemplate, MAP } = vi.hoisted(() => ({
  getSectionTemplate: vi.fn(async () => null),
  MAP: { 'kpi-cards@2': '01' } as Record<string, string>,
}))
vi.mock('@/lib/db/queries', async (orig) => ({ ...(await orig<object>()), getSectionTemplate }))
vi.mock('./sections', async (orig) => ({ ...(await orig<object>()), V2_PART_SECTIONS: MAP }))

import { resolveAeoOverviewLayout } from './layout'
import { AEO_OVERVIEW_V2_TEMPLATE, PEEC_TEMPLATE } from '../template'
import { REGISTRIES } from '@/lib/report-sections/registries'
import { lookup } from '@/lib/report-sections/registry'
import { AEO_V2_CONFIG_KEY } from '@/lib/report-sections/aeo-design-from'

beforeEach(() => getSectionTemplate.mockClear())

test('a client whose override pins a mapped v2 part is on v2', async () => {
  const client = { reportSectionConfig: { 'peec-ai': { versions: { 'kpi-cards': 2 } } } }
  const r = await resolveAeoOverviewLayout(client as never, undefined)
  expect(r.isV2).toBe(true)
  expect(r.override).toEqual({ versions: { 'kpi-cards': 2 } })
})

test('a client with no override, or one pinning nothing mapped, stays on v1', async () => {
  expect((await resolveAeoOverviewLayout({ reportSectionConfig: {} } as never, undefined)).isV2).toBe(false)
  expect((await resolveAeoOverviewLayout(null, undefined)).isV2).toBe(false)
  const other = { reportSectionConfig: { 'peec-ai': { hidden: ['competitor-gaps'] } } }
  expect((await resolveAeoOverviewLayout(other as never, undefined)).isV2).toBe(false)
})

/**
 * The start month rule (spec 5.1, 5.2): from the client's designFrom month on, the Overview is the v2 code template with
 * its own `peec-ai:v2` override; a page whose last day is before it keeps today's lookup exactly.
 */
const SPLIT = {
  slug: 'split',
  reportSectionConfig: { 'peec-ai': { designFrom: '2026-12', hidden: ['footer'], kpis: ['visibility'] } },
}

test('a page ending before the start month is the old view, with the peec-ai override', async () => {
  const old = await resolveAeoOverviewLayout(SPLIT as never, 'custom:2026-11-01,2026-11-30')
  expect(old).toMatchObject({ newView: false, isV2: false, override: SPLIT.reportSectionConfig['peec-ai'] })
  expect(getSectionTemplate).toHaveBeenCalledWith('peec-ai')
})

test('a page ending in the start month is the new view: the v2 code template and the peec-ai:v2 override', async () => {
  const now = await resolveAeoOverviewLayout(SPLIT as never, 'custom:2026-12-01,2026-12-09')
  expect(now).toMatchObject({ newView: true, isV2: true, template: AEO_OVERVIEW_V2_TEMPLATE, override: undefined })
  const withV2 = { slug: 'v2o', reportSectionConfig: { ...SPLIT.reportSectionConfig, 'peec-ai:v2': { hidden: ['cited-sources'] } } }
  expect((await resolveAeoOverviewLayout(withV2 as never, 'custom:2026-12-01,2026-12-09')).override).toEqual({ hidden: ['cited-sources'] })
})

test('a stored peec-ai template never reaches the new view', async () => {
  getSectionTemplate.mockImplementation(async () => ({ order: [{ id: 'footer', version: 1 }], labels: {}, thresholds: {} }) as never)
  try {
    const now = await resolveAeoOverviewLayout(SPLIT as never, 'custom:2026-12-01,2026-12-09')
    expect(now.template).toBe(AEO_OVERVIEW_V2_TEMPLATE)
  } finally {
    getSectionTemplate.mockImplementation(async () => null)
  }
})

test('a client with v2 pinned the old way and no start month still resolves as v2, in the old view', async () => {
  const pinnedV2Client = { slug: 'pinned', reportSectionConfig: { 'peec-ai': { versions: { 'kpi-cards': 2 } } } }
  expect(await resolveAeoOverviewLayout(pinnedV2Client as never, undefined)).toMatchObject({ newView: false, isV2: true })
})

test('a malformed start month is the old view and is logged with the slug; an absent one logs nothing', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const bad = { slug: 'bad', reportSectionConfig: { 'peec-ai': { designFrom: '2026-13' } } }
    expect(await resolveAeoOverviewLayout(bad as never, 'custom:2027-01-01,2027-01-31')).toMatchObject({ newView: false, isV2: false })
    expect(error.mock.calls).toEqual([['[aeo] designFrom setting is invalid slug=bad value="2026-13"']])
    error.mockClear()
    await resolveAeoOverviewLayout({ slug: 'none', reportSectionConfig: {} } as never, 'custom:2027-01-01,2027-01-31')
    await resolveAeoOverviewLayout(null, undefined)
    expect(error).not.toHaveBeenCalled()
  } finally {
    error.mockRestore()
  }
})

// Both report pages await this outside the section's error fallback, so a throw here takes down the whole page.
test('a stored start month that String() cannot convert is the old view, logged once, not a throw', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const peec = { designFrom: JSON.parse('{"toString":null}'), hidden: ['footer'] }
    const r = await resolveAeoOverviewLayout({ slug: 'odd', reportSectionConfig: { 'peec-ai': peec } } as never, 'custom:2027-01-01,2027-01-31')
    expect(r).toMatchObject({ newView: false, isV2: false, template: PEEC_TEMPLATE, override: { hidden: ['footer'] } })
    expect(error.mock.calls).toEqual([['[aeo] designFrom setting is invalid slug=odd value="{\\"toString\\":null}"']])
  } finally {
    error.mockRestore()
  }
})

test('the v2 template: the v2 order, PEEC_TEMPLATE labels and thresholds, every part in the peec-ai:v2 registry', () => {
  expect(AEO_OVERVIEW_V2_TEMPLATE.order.map((p) => `${p.id}@${p.version}`)).toEqual([
    'overview-synopsis@1', 'kpi-cards@2', 'visibility-chart@2', 'brand-rankings@2', 'llm-breakdown@2',
    'topic-matrix@1', 'prompt-performance@1', 'cited-sources@1', 'footer@1',
  ])
  expect(AEO_OVERVIEW_V2_TEMPLATE.labels).toEqual(PEEC_TEMPLATE.labels)
  expect(AEO_OVERVIEW_V2_TEMPLATE.thresholds).toEqual(PEEC_TEMPLATE.thresholds)
  for (const p of AEO_OVERVIEW_V2_TEMPLATE.order) expect(lookup(REGISTRIES[AEO_V2_CONFIG_KEY], p.id, p.version), `${p.id}@${p.version}`).toBeTruthy()
  expect(REGISTRIES[AEO_V2_CONFIG_KEY]).toBe(REGISTRIES['peec-ai'])
})
