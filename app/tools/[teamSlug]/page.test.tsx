import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { getSortedRoutes } from 'next/dist/shared/lib/router/utils/sorted-routes'
import { getRouteRegex } from 'next/dist/shared/lib/router/utils/route-regex'
import { TEAMS } from '@/lib/constants'

vi.mock('@/lib/auth/page-access', () => ({ requireStaff: vi.fn(async () => ({ user: { role: 'INTERNAL_ANALYST', email: 'ana@avenuez.com' } })) }))
import TeamToolsPage from './page'

afterEach(() => { cleanup(); vi.clearAllMocks() })

/** Every page under app/tools as the route Next serves it, sorted the way Next's router sorts them. */
function toolsRoutes(): string[] {
  const files = readdirSync(join(process.cwd(), 'app/tools'), { recursive: true, encoding: 'utf8' })
  const pages = files.filter((f) => /(^|\/)page\.tsx$/.test(f)).map((f) => `/tools/${f.replace(/\/?page\.tsx$/, '')}`.replace(/\/$/, ''))
  return getSortedRoutes(pages)
}
const servedBy = (path: string) => toolsRoutes().find((r) => getRouteRegex(r).re.test(path))

/** Teams whose /tools/<slug> is deliberately their own page instead of the shared picker, with why. Adding a fixed
 *  app/tools/<team>/page.tsx for any other team fails below, because it would hide that team's picker. */
const CUSTOM_TEAM_PAGES: Record<string, string> = {
  reporting: 'app/tools/reporting/page.tsx lists every client dashboard and the Add report card, not tools from TEAMS',
}

// A fixed app/tools/new-business/page.tsx used to shadow the picker, so Tools > New Business opened the Outbound
// Snapshot hub. These run over every team and tool in TEAMS, so a new one is checked the day it is added.
test.each(TEAMS.map((t) => [t.slug]))('/tools/%s lands on the team picker, unless it is a listed custom page', (slug) => {
  expect(servedBy(`/tools/${slug}`)).toBe(slug in CUSTOM_TEAM_PAGES ? `/tools/${slug}` : '/tools/[teamSlug]')
})

test('the only fixed pages at /tools/<team> are the listed custom ones', () => {
  const fixedTeamPages = toolsRoutes().filter((r) => /^\/tools\/[^/[]+$/.test(r)).map((r) => r.slice('/tools/'.length))
  expect(fixedTeamPages.sort()).toEqual(Object.keys(CUSTOM_TEAM_PAGES).sort())
})

const inAppTools = TEAMS.flatMap((team) => team.tools.filter((t) => t.url.startsWith('/tools/')).map((tool) => [team.slug, tool.slug, tool.url]))
test.each(inAppTools)('%s / %s lives at /tools/<team>/<tool slug> and has a page of its own', (team, slug, url) => {
  expect(url).toBe(`/tools/${team}/${slug}`)
  // Served by the picker would mean no page exists there, and a tool pointing back at its team's own URL is this bug.
  expect(servedBy(url)).toBe(url)
})

test('a fixed segment under /tools/new-business beats a snapshot id, and ids are UUIDs that never equal it', () => {
  expect(servedBy('/tools/new-business/aeo-outbound-snapshot')).toBe('/tools/new-business/aeo-outbound-snapshot')
  expect(servedBy('/tools/new-business/settings')).toBe('/tools/new-business/settings')
  expect(servedBy('/tools/new-business/3f2b8c1e-4d5a-4b6c-8e7f-9a0b1c2d3e4f')).toBe('/tools/new-business/[reportId]')
})

test('the New Business picker lists both tools', async () => {
  render(await TeamToolsPage({ params: Promise.resolve({ teamSlug: 'new-business' }) }))
  expect(screen.getByRole('heading', { name: 'New Business' })).toBeInTheDocument()
  expect(screen.getAllByRole('link')).toHaveLength(2)
  expect(screen.getByRole('link', { name: /AEO Outbound Snapshot/ })).toHaveAttribute('href', '/tools/new-business/aeo-outbound-snapshot')
  expect(screen.getByRole('link', { name: /AEO Opportunity Model Tool/ })).toHaveAttribute('href', '/tools/new-business/aeo-opportunity-model')
})

// The Snapshot tool points at its own hub, never back at the picker it is listed on.
test('the New Business tools in TEAMS point at their own pages', () => {
  const team = TEAMS.find((t) => t.slug === 'new-business')
  expect(team?.tools.map((t) => [t.slug, t.url])).toEqual([
    ['aeo-outbound-snapshot', '/tools/new-business/aeo-outbound-snapshot'],
    ['aeo-opportunity-model', '/tools/new-business/aeo-opportunity-model'],
  ])
})
