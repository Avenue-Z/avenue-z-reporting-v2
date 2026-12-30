import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Client } from '@/lib/db/schema'
import { PortalSidebar } from './portal-sidebar'
import { Sidebar } from './sidebar'

// Both sidebars import the sign-out server action, which pulls next-auth into the test graph.
vi.mock('@/app/actions/auth', () => ({ signOutAction: vi.fn() }))
const nav = vi.hoisted(() => ({ pathname: '' }))
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname, useSearchParams: () => new URLSearchParams('section=paid-media') }))

const client = (hiddenReports: string[]) =>
  ({ slug: 'acme', name: 'Acme', logoUrl: null, enabledReports: ['paid-media'], hiddenReports, dashSocialConfig: null }) as unknown as Client

const TABS = ['Paid Search', 'Meta Advertising', 'LinkedIn Advertising']
const shown = () => TABS.filter((name) => screen.queryByRole('link', { name }))

describe.each([
  ['dashboard', (c: Client) => <Sidebar user={{ name: 'A', email: 'a@example.com', role: 'INTERNAL_ADMIN' } as never} clients={[c]} />],
  ['portal', (c: Client) => <PortalSidebar client={c as never} />],
])('Paid Media tabs in the %s sidebar', (surface, sidebar) => {
  beforeEach(() => { nav.pathname = `/${surface}/acme/reports` })

  test('a client that hides none sees all three channels', () => {
    render(sidebar(client([])))
    expect(shown()).toEqual(TABS)
  })
  test('a channel in hidden_reports is left out, as the page already refuses to open it', () => {
    render(sidebar(client(['paid-search'])))
    expect(shown()).toEqual(['Meta Advertising', 'LinkedIn Advertising'])
  })
  test("hiding Organic Social's LinkedIn tab leaves the paid one", () => {
    render(sidebar(client(['organic-linkedin'])))
    expect(shown()).toEqual(TABS)
  })
})
