// A YouTube tile whose fall is good, from the contract through to the drawn colour (Paul, #832). Dislikes is the only one and
// Jasmine took it off the tab (2026-12-16), so nothing drawn uses this today. It is drawn here as if put back, so the way
// back keeps working: contract, outline-layout.ts youtubeRows, outline-headlines.ts selectOutlineRows, kit-tiles.tsx.
import { expect, test, vi } from 'vitest'
import { render } from '@testing-library/react'

vi.mock('@/lib/organic-social/youtube/contract', async () => {
  const actual = await vi.importActual<typeof import('@/lib/organic-social/youtube/contract')>('@/lib/organic-social/youtube/contract')
  return { ...actual, drawnTiles: actual.tiles }
})
vi.mock('@/lib/organic-social/headlines', () => import('./__mocks__/headlines'))
const { getOutlineKpis } = vi.hoisted(() => ({ getOutlineKpis: vi.fn() }))
vi.mock('@/lib/organic-social/outline-headlines', async () => ({
  ...(await vi.importActual<typeof import('@/lib/organic-social/outline-headlines')>('@/lib/organic-social/outline-headlines')),
  getOutlineKpis,
}))
vi.mock('@/lib/organic-social/outline-media', () => ({ getOutlineMediaKpis: vi.fn() }))
vi.mock('@/lib/organic-social/tile-sheets', () => ({ loadTileSheets: vi.fn().mockResolvedValue(null) }))

import { buildOutlineKpis } from '@/lib/organic-social/outline-headlines'
import { outlineSpecsFor, OUTLINE_BREAKDOWN_ROWS } from '@/lib/organic-social/outline-layout'
import { metricFor } from '@/lib/organic-social/metrics'
import { KitBreakdownSection } from './tiles-kit'
import { FIXTURE_ORGANIC_SOCIAL_CTX } from './__fixtures__/organic-social-ctx'
import kit from '../design/kit.module.css'

test('put back on the tab, Dislikes falling reads as good while Likes falling reads as bad', async () => {
  const specs = outlineSpecsFor('YOUTUBE')
  getOutlineKpis.mockResolvedValue(buildOutlineKpis('YOUTUBE',
    Object.fromEntries(specs.map((s) => [metricFor(s), { value: 50, context: 100, context_change: null }])), specs))
  const el = render(<>{await KitBreakdownSection({
    ctx: { ...FIXTURE_ORGANIC_SOCIAL_CTX, channel: 'YOUTUBE' as const }, channel: 'YOUTUBE', rows: OUTLINE_BREAKDOWN_ROWS.YOUTUBE!,
  })}</>).container
  const change = (title: string) => [...el.querySelectorAll(`.${kit.kpi}`)]
    .find((t) => t.querySelector(`.${kit.t}`)?.textContent === title)!.querySelector(`.${kit.d} span`)!.className
  expect(change('Dislikes')).toContain(kit.up)
  expect(change('Likes')).toContain(kit.down)
})
