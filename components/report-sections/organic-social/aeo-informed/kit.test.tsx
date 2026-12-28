// The AEO Informed Social tab's look: the design kit on every month (spec 2026-12-28-aeo-tab-concept-rebuild.md, section 6), whatever the
// client's `design` or designFrom says; those still decide what the team can write on it (section.test.tsx).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import type { AeoTabResult } from '@/lib/organic-social/aeo-tab/load'

const { getClientBySlug, getAeoTabData, clock } = vi.hoisted(() => ({
  getClientBySlug: vi.fn(), getAeoTabData: vi.fn(),
  clock: { value: { today: '2026-11-12', lastCompleteUtcDay: '2026-11-11', liveDayInProgress: false } },
}))
const { getChartNotes } = vi.hoisted(() => ({ getChartNotes: vi.fn(async () => [] as unknown[]) }))
vi.mock('@/lib/db/queries', async (orig) => ({ ...(await orig<object>()), getClientBySlug, getCommentaryForViewPrefix: vi.fn(async () => []) }))
vi.mock('@/lib/organic-social/chart-notes/select', () => ({ getChartNotes }))
vi.mock('@/app/actions/chart-notes', () => ({ saveChartNoteAction: vi.fn(), approveChartNoteAction: vi.fn(), revokeChartNoteAction: vi.fn(), deleteChartNoteDraftAction: vi.fn() }))
vi.mock('@/lib/organic-social/aeo-tab/data', () => ({ getAeoTabData }))
vi.mock('@/lib/organic-social/locked-range', async (orig) => ({ ...(await orig<object>()), requestClock: () => clock.value }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/x', useSearchParams: () => new URLSearchParams() }))
// Recharts draws nothing inside ResponsiveContainer in jsdom (it measures 0 by 0): give it a size, as the goldens do.
vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts')
  const { cloneElement } = await import('react')
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) =>
      cloneElement(children, { width: 600, height: 220 }),
  }
})

import { RICH, world, input } from '@/lib/organic-social/aeo-informed/test-world'
import { toTabResult } from '@/lib/organic-social/aeo-tab/load'
import { ExportModeProvider } from '@/components/export/export-mode'
import { AeoInformedSection } from './section'
import kit from '../design/kit.module.css'

let RESULT: AeoTabResult
beforeAll(async () => {
  const actual = await vi.importActual<typeof import('@/lib/organic-social/aeo-informed')>('@/lib/organic-social/aeo-informed')
  RESULT = toTabResult(await actual.getAeoInformedSocial(input(world(RICH).reader)))
})

const SETTING = { enabled: true, allTimeFrom: '2026-01-22' }
const clientWith = (aeoInformedSocial: object, dsc: Record<string, unknown> = { designFrom: '2026-10' }) => ({
  id: 'client-uuid', slug: 'a-client', peecCustomerProjectId: 'or_TEST_PROJECT', dashSocialConfig: { brandId: 1, ...dsc, aeoInformedSocial },
})
const OCT = 'custom:2026-10-01,2026-10-31'
const props = (o: Partial<Parameters<typeof AeoInformedSection>[0]> = {}) => ({ clientSlug: 'a-client', servedRange: OCT, aeo: 'month' as const, role: 'INTERNAL_ADMIN', deadlineMs: 120_000, monthKey: '2026-10', ...o })
const draw = async (exporting: boolean, o: Partial<Parameters<typeof AeoInformedSection>[0]> = {}) => {
  const node = await AeoInformedSection(props(o))
  return render(exporting ? <ExportModeProvider>{node}</ExportModeProvider> : <>{node}</>).container
}
beforeEach(() => {
  getClientBySlug.mockReset(); getAeoTabData.mockReset()
  getClientBySlug.mockResolvedValue(clientWith(SETTING))
  getAeoTabData.mockResolvedValue({ kind: 'ok', result: RESULT, locked: false })
})
afterEach(() => vi.restoreAllMocks())

const VIEWS = [
  ['staff', { role: 'INTERNAL_ADMIN' }, false],
  ['a client', { role: 'CLIENT_VIEWER' }, false],
  ['the PDF export', { role: 'CLIENT_VIEWER' }, true],
] as const

describe('the kit look', () => {
  it.each(VIEWS)('for %s: the kit\'s colors, 40px between blocks, three kit tiles, and a line per brand', async (_who, view, exporting) => {
    const c = await draw(exporting, view)
    const top = c.querySelector(`.${kit.root}`)!
    expect(top.classList.contains('space-y-10')).toBe(true)
    expect(c.querySelectorAll(`[data-aeo-block="tiles"] .${kit.kpi}`)).toHaveLength(3)
    expect(c.querySelectorAll('.recharts-line')).toHaveLength(RESULT.trend.series.length)
  })
  it('is the same with or without `design`, and on a month before designFrom', async () => {
    const markup = async (setting: object, dsc: Record<string, unknown>) => {
      getClientBySlug.mockResolvedValue(clientWith(setting, dsc))
      return (await draw(false)).innerHTML.replace(/_r_[0-9a-z]+_/g, '<id>').replace(/recharts\d+-/g, 'recharts<id>-')
    }
    const now = await markup({ ...SETTING, design: 'kit', hideFourthGraph: true }, { designFrom: '2026-10' })
    expect(await markup(SETTING, {})).toBe(now)
    expect(await markup({ ...SETTING, design: 'kit' }, { designFrom: '2026-11' })).toBe(now)
  })
  it('carries the glow\'s marker once, in every state', async () => {
    for (const answer of [{ kind: 'ok', result: RESULT, locked: false }, { kind: 'no-chats' }, { kind: 'error', reason: 'timeout' }, { kind: 'error', reason: 'error' }]) {
      getAeoTabData.mockResolvedValue(answer)
      expect((await draw(false)).querySelectorAll(`.${kit.glowMark}`).length, JSON.stringify(answer).slice(0, 40)).toBe(1)
    }
  })
})

describe('a note\'s mark', () => {
  it('an approved note is drawn on the chart as a number, at its week', async () => {
    getClientBySlug.mockResolvedValue(clientWith(SETTING, { designFrom: '2026-10', reportingMonths: { firstMonth: '2026-08' } }))
    getChartNotes.mockResolvedValue([{ id: 'n1', chart: 'aeo-used-as-source', day: RESULT.trend.weeks[1].start, body: 'Post went viral', postIds: [], status: 'approved',
      approvedAt: new Date('2026-11-01T00:00:00Z'), updatedAt: new Date('2026-11-01T00:00:00Z'), deletedAt: null }])
    const c = await draw(false, { role: 'CLIENT_VIEWER', viewer: { role: 'CLIENT_VIEWER', email: 'c@client.test', preview: false, exporting: false } })
    const marks = c.querySelectorAll('[data-aeo-block="trend"] [data-note-mark]')
    expect(marks).toHaveLength(1)
    expect(marks[0].textContent).toContain('Post went viral')
  })
})
