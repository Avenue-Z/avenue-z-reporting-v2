// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/db/queries', () => ({ getClientBySlug: vi.fn() }))
vi.mock('@/lib/paid-media/v2/data', () => ({ getChannelTab: vi.fn(), getExecSummary: vi.fn() }))

import { auth } from '@/auth'
import { getClientBySlug } from '@/lib/db/queries'
import { getChannelTab, getExecSummary } from '@/lib/paid-media/v2/data'
import { EMPTY_PARTS } from '@/lib/paid-media/v2/metrics'
import { GET } from './route'

const session = (user: unknown) => (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(user ? { user } : null)
const get = (qs: string) => GET(new NextRequest(`https://reports.example.test/api/paid-media/csv?${qs}`))
const BASE = 'client=acme&dateRange=custom:2026-11-01,2026-11-30'
const row = (over: object) => ({ ...EMPTY_PARTS, spend: 100, impressions: 1000, clicks: 50, purchases: 5, revenue: 300, key: 'k1', name: 'Row one', href: null, ...over })

beforeEach(() => {
  vi.clearAllMocks()
  session({ role: 'INTERNAL_ADMIN', email: 'staff@avenuez.com' })
  vi.mocked(getClientBySlug).mockResolvedValue({ slug: 'acme', paidMediaConfig: { internalOnly: true, channels: ['meta', 'google-ads'] } } as never)
})

describe('access', () => {
  test('a non-staff session or none is 403 and nothing is read', async () => {
    session({ role: 'CLIENT_VIEWER', clientSlug: 'acme' })
    expect((await get(`${BASE}&table=channels`)).status).toBe(403)
    session(null)
    expect((await get(`${BASE}&table=channels`)).status).toBe(403)
    expect(getClientBySlug).not.toHaveBeenCalled()
  })
  test('a client without a config, or no client, is 404', async () => {
    vi.mocked(getClientBySlug).mockResolvedValueOnce({ slug: 'acme', paidMediaConfig: null } as never)
    expect((await get(`${BASE}&table=channels`)).status).toBe(404)
    vi.mocked(getClientBySlug).mockResolvedValueOnce(null)
    expect((await get(`${BASE}&table=channels`)).status).toBe(404)
    expect((await get(`client=Bad/Slug&table=channels`)).status).toBe(404)
  })
  test('a channel the config does not list is 404 and nothing is read', async () => {
    vi.mocked(getClientBySlug).mockResolvedValue({ slug: 'acme', paidMediaConfig: { internalOnly: true, channels: ['meta'] } } as never)
    for (const table of ['breakdown', 'trend']) expect((await get(`${BASE}&table=${table}&channel=google-ads`)).status).toBe(404)
    expect(getChannelTab).not.toHaveBeenCalled()
  })
  test('an unknown table, level or channel is 400 and never echoed', async () => {
    for (const qs of ['table=<script>', 'table=breakdown&channel=meta&level=<b>', 'table=breakdown&channel=<i>']) {
      const r = await get(`${BASE}&${qs}`)
      expect(r.status).toBe(400)
      expect(await r.text()).not.toMatch(/[<>]/)
    }
  })
})

describe('the CSV', () => {
  test('the breakdown for a drill-down has the same rows as the table, drill ids passed through', async () => {
    vi.mocked(getChannelTab).mockResolvedValue({
      breakdown: {
        level: 'ad_set', outcomes: 'platform', unattributed: { spend: 7 },
        rows: [row({}), row({ key: null, name: '(campaign level)', spend: 2, revenue: null })],
      },
    } as never)
    const r = await get(`${BASE}&table=breakdown&channel=google-ads&level=ad_set&campaign=c9`)
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(r.headers.get('content-disposition')).toBe('attachment; filename="acme-paid-media-breakdown-2026-11-01-2026-11-30.csv"')
    const lines = (await r.text()).split('\r\n')
    expect(lines[0]).toBe('Ad set,Spend,Impressions,Clicks,CTR,Conversions (platform-reported),Conversion value (platform-reported),CPA,ROAS')
    expect(lines[1]).toBe('Row one,100,1000,50,0.05,5,300,20,3')
    expect(lines[2]).toMatch(/^\(campaign level\),2,1000,50,0.05,5,,/)
    expect(lines[3]).toMatch(/^Not matched to an ad set,7,,/)
    expect(getChannelTab).toHaveBeenCalledWith(expect.anything(), 'google-ads', expect.anything(), 'day', { level: 'ad_set', campaignId: 'c9' })
  })

  test('the channels table is the executive summary rows, with a missing number empty', async () => {
    vi.mocked(getExecSummary).mockResolvedValue({
      channels: [{ channel: 'meta', label: 'Meta', via: 'platform', spend: 10, revenue: null, purchases: 2, cpa: 5, aov: null, roas: null, shareOfSpend: 0.5, status: 'no_goal', href: null }],
    } as never)
    const text = await (await get(`${BASE}&table=channels`)).text()
    expect(text).toBe('Channel,Source,Spend,Revenue,Purchases,CPA,AOV,ROAS,Share of spend,Status\r\nMeta,platform,10,,2,5,,,0.5,No goal\r\n')
  })

  test('a trend without a channel is the summary trend', async () => {
    vi.mocked(getExecSummary).mockResolvedValue({ trend: [{ bucket: '2026-11-01', spend: 1, revenue: null, purchases: null, roas: null, cpa: null }] } as never)
    expect(await (await get(`${BASE}&table=trend`)).text()).toBe('Period,Spend,Revenue,Purchases,ROAS,CPA\r\n2026-11-01,1,,,,\r\n')
  })

  test('a campaign name that looks like a formula is neutralised', async () => {
    vi.mocked(getChannelTab).mockResolvedValue({ breakdown: { level: 'campaign', outcomes: 'triple_whale', unattributed: null, rows: [row({ name: '=HYPERLINK("x")' })] } } as never)
    expect(await (await get(`${BASE}&table=breakdown&channel=meta`)).text()).toContain(`"'=HYPERLINK(""x"")"`)
  })
})
