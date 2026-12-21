import { afterEach, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { RATE_SOURCES } from '@/lib/aeo-opportunity-model/contract'
import { evidenceSchema, liveReportSource } from '@/lib/aeo-opportunity-model/evidence'
import { MODEL_RATES } from '@/lib/aeo-opportunity-model/model'
import { SAMPLE_SOURCE } from '@/lib/aeo-opportunity-model/preview-example'
import { panelEntries, SourcesPanel } from './sources-panel'

afterEach(cleanup)

const none = { lifts: { Low: 10, Base: 20, High: 30 }, lifetimeRevenue: null, costPerClick: null }

test('every entry is classed and sourced, the three groups are there, and the fixed lines cite Inputs!E16:E19 word for word', () => {
  const entries = panelEntries(SAMPLE_SOURCE, none, MODEL_RATES)
  expect(new Set(entries.map((e) => e.group))).toEqual(new Set(['observed', 'entered', 'fixed']))
  for (const entry of entries) expect(entry.source.trim()).not.toBe('')
  expect(entries.filter((e) => e.group === 'fixed').map((e) => e.source)).toEqual(Object.values(RATE_SOURCES))
  expect(entries.filter((e) => e.group === 'fixed').map((e) => e.value)).toEqual(['47.5%', '20%', '6.4%', '11.4%'])
})

test('observed lists what spec 5.5 names, from the evidence', () => {
  const observed = panelEntries(SAMPLE_SOURCE, none, MODEL_RATES).filter((e) => e.group === 'observed')
  expect(observed.map((e) => [e.label, e.value])).toEqual([
    ['Current AI visibility', '14.39%'], ['Prompt count', '20'], ['Zero count', '10'],
    ['Peec dates', 'November 24, 2026'], ['Peec engines', 'ChatGPT, Gemini, Google AI Overview'],
    ['Profound month', 'October 2026'], ['Ahrefs retrieval time', 'Checked December 3, 2026'],
  ])
})

test('entered shows the lifts, and Not entered for a missing dollar figure, never $0.00, while a real 0 shows', () => {
  const entered = (ltv: number | null, cpc: number | null) => panelEntries(SAMPLE_SOURCE, { ...none, lifetimeRevenue: ltv, costPerClick: cpc }, MODEL_RATES)
    .filter((e) => e.group === 'entered').map((e) => [e.label, e.value])
  expect(entered(null, null)).toEqual([
    ['Low visibility lift', '10 pp'], ['Base visibility lift', '20 pp'], ['High visibility lift', '30 pp'],
    ['Industry average LTV ($)', 'Not entered'], ['Industry average CPC ($)', 'Not entered'],
  ])
  expect(entered(250, 0).slice(3)).toEqual([['Industry average LTV ($)', '$250.00'], ['Industry average CPC ($)', '$0.00']])
})

test('a forecast length that is not 12 is one more entered line after the lifts, and 12 adds nothing', () => {
  const today = panelEntries(SAMPLE_SOURCE, none, MODEL_RATES)
  expect(panelEntries(SAMPLE_SOURCE, { ...none, horizonMonths: 12 }, MODEL_RATES)).toEqual(today)
  const longer = panelEntries(SAMPLE_SOURCE, { ...none, horizonMonths: 24 }, MODEL_RATES)
  const at = longer.findIndex((e) => e.label === 'Forecast length')
  expect(longer[at]).toEqual({ group: 'entered', label: 'Forecast length', value: '24 months', source: 'You entered' })
  expect(longer[at - 1].label).toBe('High visibility lift')
  expect(longer.filter((_, i) => i !== at)).toEqual(today)
})

test('a live pitch with no Ahrefs call says so for the retrieval time', () => {
  const evidence = evidenceSchema.parse({
    version: 2, pitch: { id: 'p', name: 'P' }, brandName: 'B', setupRevision: 1, loadedAt: '2026-12-08T10:00:00.000Z',
    peec: { startDate: '2026-11-01', endDate: '2026-11-30', engines: ['ChatGPT', 'Gemini'] },
    profound: { month: '2026-11', region: 'USA', platform: 'chatgpt.com', matchType: 'phrase_match' },
    ahrefs: { retrievedAt: null, units: null, requests: [] },
    observed: { promptCount: 1, zeroCount: 0, meanVisibility: 0.5, visibleChats: 1, totalChats: 2 },
    competitors: { status: 'none-tracked' }, rows: [],
  })
  const observed = panelEntries(liveReportSource(evidence), none, MODEL_RATES).filter((e) => e.group === 'observed')
  expect(observed.find((e) => e.label === 'Ahrefs retrieval time')?.value).toBe('Not needed')
  expect(observed.find((e) => e.label === 'Peec dates')?.value).toBe('November 1, 2026 to November 30, 2026')
})

// New business call, 2026-12-16: one section to open, so a screenshare starts without it.
test('the panel starts closed under its name, and opens and closes on its heading, apart from How it\'s calculated', () => {
  render(<SourcesPanel entries={panelEntries(SAMPLE_SOURCE, none, MODEL_RATES)} methodology={['First note.']} />)
  const region = screen.getByRole('region', { name: 'Assumptions and sources' })
  const heading = within(region).getByRole('heading', { level: 2, name: 'Assumptions and sources' })
  const outer = heading.closest('details')!
  const inner = within(region).getByText("How it's calculated").closest('details')!
  const seen = () => [outer.open, inner.open]
  expect(heading).toBeVisible()
  expect(outer.querySelector('svg')).toHaveClass('group-open:rotate-180')
  expect(seen()).toEqual([false, false])
  for (const line of ['14.39%', "How it's calculated", 'First note.']) expect(within(region).getByText(line)).not.toBeVisible()
  fireEvent.click(heading)
  expect(seen()).toEqual([true, false])
  expect(within(region).getByText('14.39%')).toBeVisible()
  expect(within(region).getByText('First note.')).not.toBeVisible()
  fireEvent.click(within(region).getByText("How it's calculated"))
  expect(seen()).toEqual([true, true])
  expect(within(region).getByText('First note.')).toBeVisible()
  fireEvent.click(heading)
  expect(seen()).toEqual([false, true])
  expect(within(region).getByText('14.39%')).not.toBeVisible()
})

test('the panel renders each group under its heading with the methodology under it', () => {
  render(<SourcesPanel entries={panelEntries(SAMPLE_SOURCE, none, MODEL_RATES)} methodology={['First note.', 'Second note.']} />)
  fireEvent.click(screen.getByText('Assumptions and sources'))
  const panel = within(screen.getByRole('region', { name: 'Assumptions and sources' }))
  const fixed = within(panel.getByRole('region', { name: 'Fixed by the model' }))
  for (const source of Object.values(RATE_SOURCES)) expect(fixed.getByText(source)).toBeVisible()
  const entered = within(panel.getByRole('region', { name: 'You entered' }))
  expect(entered.getAllByText('Not entered')).toHaveLength(2)
  expect(within(panel.getByRole('region', { name: 'Observed' })).getByText('14.39%')).toBeVisible()
  expect(panel.getByText("How it's calculated")).toBeVisible()
  expect(panel.getByText('First note.')).toBeInTheDocument()
})
