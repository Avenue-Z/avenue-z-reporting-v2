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

beforeEach(() => getSectionTemplate.mockClear())

test('a client whose override pins a mapped v2 part is on v2', async () => {
  const client = { reportSectionConfig: { 'peec-ai': { versions: { 'kpi-cards': 2 } } } }
  const r = await resolveAeoOverviewLayout(client as never)
  expect(r.isV2).toBe(true)
  expect(r.override).toEqual({ versions: { 'kpi-cards': 2 } })
})

test('a client with no override, or one pinning nothing mapped, stays on v1', async () => {
  expect((await resolveAeoOverviewLayout({ reportSectionConfig: {} } as never)).isV2).toBe(false)
  expect((await resolveAeoOverviewLayout(null)).isV2).toBe(false)
  const other = { reportSectionConfig: { 'peec-ai': { hidden: ['competitor-gaps'] } } }
  expect((await resolveAeoOverviewLayout(other as never)).isV2).toBe(false)
})
