// #539 across a whole tab (spec docs/superpowers/specs/2026-11-30-os-phase3-analysis-boxes.md, sections 4.2 to 4.5): the
// body with the real part registry, every async part resolved as the server would. On a kit month every trend graph gets
// its box and every box read on a tab asks with the same arguments (so React.cache makes it one query per tab per render);
// on a month before designFrom no box is drawn and nothing is read.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Suspense, isValidElement, type ReactElement, type ReactNode } from 'react'
import { auth } from '@/auth'

vi.mock('@/lib/organic-social/followers', () => import('./parts/__mocks__/followers'))
vi.mock('@/lib/organic-social/trends', () => import('./parts/__mocks__/trends'))
vi.mock('@/lib/organic-social/graph-posts', () => ({ graphPosts: vi.fn(async () => []) }))
vi.mock('@/lib/organic-social/annotation-hides/select', () => ({ getAnnotationHides: vi.fn(async () => new Set<string>()) }))
vi.mock('@/lib/organic-social/chart-notes/select', () => ({ getChartNotes: vi.fn(async () => []) }))
vi.mock('./social-listening/analysis', () => ({ SlAnalysis: function SlAnalysis() { return null } }))
const { getSectionTemplate, getClientBySlug, getCommentaryForViewPrefix } = vi.hoisted(() => ({
  getSectionTemplate: vi.fn(), getClientBySlug: vi.fn(), getCommentaryForViewPrefix: vi.fn(async (): Promise<unknown[]> => []),
}))
vi.mock('@/lib/db/queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db/queries')>()),
  getSectionTemplate, getClientBySlug, getCommentaryForViewPrefix,
}))

import { OrganicSocialBody } from './index'
import { buildOrganicSocialCtx } from './ctx'
import { SlAnalysis } from './social-listening/analysis'

const OCT = 'custom:2026-10-01,2026-10-31'
const NOV = 'custom:2026-11-01,2026-11-23'
// Only the trend parts, so the whole tab resolves on the shared data mocks.
const PLATFORM = { order: [{ id: 'follower-graph', version: 3 }, { id: 'engagement-trend', version: 3 }], labels: {}, thresholds: {} }
const OVERVIEW = { order: [{ id: 'engagement-trend', version: 4 }], labels: {}, thresholds: {} }
const KIT = { id: 'c1', slug: 'c', dashSocialConfig: { brandId: 1, reportingMonths: { firstMonth: '2026-08' }, designFrom: '2026-11' } }

/** Every element the tab returns, with Suspense opened and async server components awaited, as the server would. */
async function resolve(node: ReactNode, out: ReactElement[] = []): Promise<ReactElement[]> {
  if (Array.isArray(node)) { for (const n of node) await resolve(n, out); return out }
  if (!isValidElement(node)) return out
  const el = node as ReactElement<Record<string, unknown>>
  out.push(el)
  if (el.type === Suspense) return resolve(el.props.children as ReactNode, out)
  if (typeof el.type === 'function' && el.type.constructor.name === 'AsyncFunction') {
    return resolve(await (el.type as (p: unknown) => Promise<ReactNode>)(el.props), out)
  }
  for (const k of ['children', 'card']) if (el.props[k] !== undefined) await resolve(el.props[k] as ReactNode, out)
  if (el.props.box && typeof el.props.box === 'object' && 'node' in (el.props.box as object)) await resolve((el.props.box as { node: ReactNode }).node, out)
  return out
}
async function tab(channel: 'INSTAGRAM' | null, dateRange: string) {
  getSectionTemplate.mockResolvedValue(channel ? PLATFORM : OVERVIEW)
  getCommentaryForViewPrefix.mockClear()
  const ctx = buildOrganicSocialCtx({ clientSlug: 'c', dateRange, compareRange: 'previous_period', channel, view: null })
  const els = await resolve(await OrganicSocialBody({ ctx }))
  return { boxes: els.filter((e) => e.type === SlAnalysis).map((e) => (e.props as { viewKey: string }).viewKey), reads: getCommentaryForViewPrefix.mock.calls }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-24T15:00:00Z'))
  vi.mocked(auth).mockResolvedValue({ user: { role: 'INTERNAL_ADMIN', email: 'staff@avenuez.com' } } as never)
  getClientBySlug.mockResolvedValue(KIT)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => { vi.useRealTimers(); vi.mocked(auth).mockReset(); vi.restoreAllMocks() })

describe('analysis boxes across a whole tab', () => {
  test('a kit month on a platform tab: a box under each trend graph, every read with the same arguments', async () => {
    const { boxes, reads } = await tab('INSTAGRAM', NOV)
    expect(boxes).toEqual(['organic-social:chart:instagram:followers', 'organic-social:chart:instagram:engagements'])
    expect(reads.length).toBeGreaterThan(0)
    expect(new Set(reads.map((a) => JSON.stringify(a))).size).toBe(1)
    expect(reads[0]).toEqual(['c1', 'organic-social:chart:instagram:'])
  })

  test('a kit month on Overview: the engagement graph box, on the Overview prefix', async () => {
    const { boxes, reads } = await tab(null, NOV)
    expect(boxes).toEqual(['organic-social:chart:overview:engagements'])
    expect(new Set(reads.map((a) => JSON.stringify(a)))).toEqual(new Set([JSON.stringify(['c1', 'organic-social:chart:overview:'])]))
  })

  test('a month before designFrom: no box anywhere and no box read', async () => {
    for (const channel of ['INSTAGRAM', null] as const) {
      const { boxes, reads } = await tab(channel, OCT)
      expect(boxes).toEqual([])
      expect(reads).toEqual([])
    }
  })
})
