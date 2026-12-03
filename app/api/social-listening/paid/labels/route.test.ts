// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/organic-social/paid-sentiment/store', () => ({ runRow: vi.fn(), runComments: vi.fn() }))

import { auth } from '@/auth'
import { runComments, runRow } from '@/lib/organic-social/paid-sentiment/store'
import { GET } from './route'

const RUN = '7f1c2e3a-1111-4111-8111-111111111111'
const session = (user: unknown) => (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(user ? { user } : null)
const get = (id = RUN) => GET(new NextRequest(`https://reports.example.test/api/social-listening/paid/labels?run=${id}`))
// Made-up comments only.
const row = (cid: number, text: string, theme: string | null = 'cost') => ({ cid, interactionId: `i${cid}`, commentAt: '2026-11-03T10:00:00.000Z', text, textHash: 'h', cut: false, sentiment: 'negative', ambiguous: false, theme })

beforeEach(() => {
  vi.clearAllMocks()
  session({ role: 'INTERNAL_ADMIN', email: 'staff@avenuez.com' })
  vi.mocked(runRow).mockResolvedValue({ id: RUN, month: '2026-11-01' } as never)
  vi.mocked(runComments).mockResolvedValue([row(1, 'Too expensive, "really"'), row(2, '=SUM(A1:A9) and more', null), row(3, 'Line one\nline two')] as never)
})

describe('the labels CSV (spec 8.3)', () => {
  test('staff get every label as RFC 4180 CSV, with spreadsheet formulas neutralised', async () => {
    const r = await get()
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(r.headers.get('content-disposition')).toBe('attachment; filename="paid-ads-sentiment-labels-2026-11.csv"')
    const text = await r.text()
    expect(text.split('\r\n')[0]).toBe('interaction_id,comment_at,comment,sentiment,ambiguous,theme')
    expect(text).toContain('i1,2026-11-03T10:00:00.000Z,"Too expensive, ""really""' + '",negative,false,cost')
    expect(text).toContain(`i2,2026-11-03T10:00:00.000Z,'=SUM(A1:A9) and more,negative,false,`)
    expect(text).toContain('"Line one\nline two"')
  })

  test('a client role, no session, a bad id or an unknown run is 404', async () => {
    session({ role: 'CLIENT_VIEWER', email: 'c@client.test', clientSlug: 'a' })
    expect((await get()).status).toBe(404)
    session(null)
    expect((await get()).status).toBe(404)
    session({ role: 'INTERNAL_ADMIN', email: 'staff@avenuez.com' })
    expect((await get('nope')).status).toBe(404)
    vi.mocked(runRow).mockResolvedValue(null)
    expect((await get()).status).toBe(404)
  })
})
