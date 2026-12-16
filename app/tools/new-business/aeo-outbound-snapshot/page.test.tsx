import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

const m = vi.hoisted(() => ({ access: vi.fn(), list: vi.fn(), counts: vi.fn(), stats: vi.fn(), hub: vi.fn() }))
vi.mock('@/lib/auth/page-access', () => ({ requireStaff: vi.fn(async () => ({ user: { role: 'INTERNAL_ANALYST', email: 'ana@avenuez.com' } })) }))
vi.mock('@/lib/aeo-outbound/access', () => ({ outboundAccess: m.access }))
vi.mock('@/lib/aeo-outbound/store', async (o) => ({ ...(await o<object>()), listReportSummaries: m.list, hubCounts: m.counts, projectStats: m.stats }))
vi.mock('@/components/aeo-outbound/hub', () => ({ OutboundHub: (p: { q: string }) => { m.hub(p); return <p>hub q={p.q}</p> } }))
import HubPage from './page'

afterEach(() => { cleanup(); vi.clearAllMocks() })
const page = async () => render(await HubPage({ searchParams: Promise.resolve({}) }))

// Final review M4: the hub is Ryan's first screen, so unreadable settings say try again there too (spec v1.1 §19.7, A3).
test('settings that could not be read say try again on the hub, not that Ryan has no access', async () => {
  m.access.mockResolvedValue({ ok: false, admins: [], reason: 'unavailable' })
  await page()
  expect(screen.getByText("Couldn't check access just now. Reload in a moment.")).toBeInTheDocument()
  expect(screen.queryByText(/limited to the New Business team/)).toBeNull()
  expect(m.list).not.toHaveBeenCalled()
})

test('a real refusal still shows no access on the hub', async () => {
  m.access.mockResolvedValue({ ok: false, admins: ['ryan@avenuez.com'], reason: 'forbidden' })
  await page()
  expect(screen.getByText(/limited to the New Business team/)).toBeInTheDocument()
  expect(m.list).not.toHaveBeenCalled()
})

// The hub moved off /tools/new-business (now the tool picker) to its own URL; its ?q= search still works there.
test('the hub at /tools/new-business/aeo-outbound-snapshot searches by its q parameter', async () => {
  m.access.mockResolvedValue({ ok: true, admin: false })
  m.list.mockResolvedValue({ rows: [], cursor: null })
  m.counts.mockResolvedValue({ all: 0, draft: 0, live: 0, revoked: 0, failed: 0 })
  m.stats.mockResolvedValue({})
  render(await HubPage({ searchParams: Promise.resolve({ q: '  Acme  ' }) }))
  expect(m.list).toHaveBeenCalledWith({ q: 'Acme' })
  expect(m.counts).toHaveBeenCalledWith('Acme', expect.any(Date))
  expect(screen.getByText('hub q=Acme')).toBeInTheDocument()
})
