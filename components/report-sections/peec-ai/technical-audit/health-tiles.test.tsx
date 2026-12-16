// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { ViewMetrics } from '@/lib/technical-audit/kpis'

// The ⓘ is hover-only on the page; render its text so the source path can be read.
vi.mock('@/components/ui/info-tooltip', () => ({ InfoTooltip: ({ text }: { text: string }) => <span data-testid="info">{text}</span> }))

import kit from '../../organic-social/design/kit.module.css'
import { gaugeBand, HealthTiles } from './health-tiles'

afterEach(cleanup)

const EMPTY: ViewMetrics = {
  sfIssueTypesIssue: null, sfIssueTypesWarning: null, sfIssueTypesOpportunity: null, sfUrlsIssue: null, sfUrlsWarning: null,
  sfUrlsOpportunity: null, ahrefsHealthScore: null, gscIndexed: null, gscNotIndexed: null, cwvMobilePoor: null, cwvMobileNi: null,
  cwvMobileGood: null, cwvDesktopPoor: null, cwvDesktopNi: null, cwvDesktopGood: null,
}
const REASONS = { sf: 'Issues Overview not in this crawl’s export', ahrefs: 'Ahrefs API returned 403' }

describe('HealthTiles', () => {
  test('gauge bands: red below 50, amber 50 to 79, green from 80', () => {
    expect(gaugeBand(49)).toBe('red')
    expect(gaugeBand(50)).toBe('amber')
    expect(gaugeBand(79)).toBe('amber')
    expect(gaugeBand(80)).toBe('green')
  })

  test('each tile’s ⓘ starts with its source path', () => {
    render(<HealthTiles metrics={EMPTY} prevMetrics={null} previousDate={null} viewer="client" reasons={{}} />)
    const infos = screen.getAllByTestId('info').map((e) => e.textContent ?? '')
    const paths = [
      'Ahrefs Site Audit > Overview > Health Score',
      'Screaming Frog > Issues tab',
      'GSC > Indexing > Pages',
      'GSC > Experience > Core Web Vitals',
    ]
    expect(infos).toHaveLength(4)
    paths.forEach((p, i) => expect(infos[i].startsWith(p)).toBe(true))
  })

  test('Issues, Warnings and Opportunities each say what they are, beside their label', () => {
    const m = { ...EMPTY, sfIssueTypesIssue: 14, sfIssueTypesWarning: 26, sfIssueTypesOpportunity: 33 }
    render(<HealthTiles metrics={m} prevMetrics={null} previousDate={null} viewer="client" reasons={{}} />)
    const hintOf = (label: string) => screen.getByText(label).parentElement!.querySelector('[data-testid="info"]')?.textContent
    // No hint ranks its category: the crawl gives each issue a priority of its own, apart from its type (Thomas, PR #816).
    expect(hintOf('Issues')).toBe('Problems found on the site that should ideally be fixed.')
    expect(hintOf('Warnings')).toBe('Things worth checking. Some need a fix, and others are fine as they are.')
    expect(hintOf('Opportunities')).toBe('Possible improvements, not errors. Some are worth making, and others may not suit the site.')
  })

  test('an empty Ahrefs or SF tile shows the run’s reason to the team, not to a client', () => {
    render(<HealthTiles metrics={EMPTY} prevMetrics={null} previousDate={null} viewer="team" reasons={REASONS} />)
    expect(screen.getAllByText('No data for this snapshot')).toHaveLength(2)
    expect(screen.getByText(REASONS.ahrefs)).toBeTruthy()
    expect(screen.getByText(REASONS.sf)).toBeTruthy()
    cleanup()
    render(<HealthTiles metrics={EMPTY} prevMetrics={null} previousDate={null} viewer="client" reasons={REASONS} />)
    expect(screen.getAllByText('No data for this snapshot')).toHaveLength(2)
    expect(screen.queryByText(REASONS.ahrefs)).toBeNull()
    expect(screen.queryByText(REASONS.sf)).toBeNull()
  })

  test('a tile on the kit: title with its hint, source, value, and a change whose number alone has the color', () => {
    const m = { ...EMPTY, ahrefsHealthScore: 82, gscIndexed: 75, gscNotIndexed: 25 }
    const prev = { ...EMPTY, ahrefsHealthScore: 79, gscIndexed: 80, gscNotIndexed: 20 }
    const { container } = render(<HealthTiles metrics={m} prevMetrics={prev} previousDate="2026-10-01" viewer="client" reasons={{}} />)
    const tiles = [...container.querySelectorAll(`.${kit.kpi}`)]
    expect(tiles).toHaveLength(4)
    expect(tiles.map((t) => [...t.querySelector(`.${kit.th}`)!.children].map((x) => x.tagName))).toEqual(Array(4).fill(['H3', 'SPAN']))
    expect(tiles.map((t) => [t.querySelector(`.${kit.th} > h3.${kit.t}`)!.textContent, t.querySelector(`.${kit.s}`)!.textContent])).toEqual([
      ['Site health score', 'Ahrefs Site Audit'], ['Crawl issues by type', 'Screaming Frog Issues Overview'],
      ['Indexing coverage', 'GSC Page indexing upload'], ['Core Web Vitals', 'GSC Core Web Vitals uploads'],
    ])
    expect([tiles[0], tiles[2]].map((t) => t.querySelector(`.${kit.v}`)!.textContent)).toEqual(['82', '75.0%'])
    const changes = [tiles[0], tiles[2]].map((t) => t.querySelector<HTMLElement>(`.${kit.d}`)!)
    expect(changes.map((d) => d.textContent)).toEqual(['+3 pts vs Oct 1, 2026', '−5.0 pts vs Oct 1, 2026'])
    expect(changes.map((d) => d.querySelector('span')!.style.color)).toEqual(['rgb(96, 255, 128)', 'rgb(255, 68, 68)'])
    for (const d of changes) expect(d.classList.contains('text-text-muted')).toBe(true)
    // The kit sets a tile's sizes and weights, so a Tailwind one on the same element would do nothing.
    for (const el of container.querySelectorAll(`.${kit.t}, .${kit.v}, .${kit.d}, .${kit.s}`)) expect(el.className).not.toMatch(/text-(xs|sm|3xl)|font-|\bm[tb]-/)
    for (const t of tiles) expect(t.hasAttribute('data-export-block')).toBe(true)
  })
})
