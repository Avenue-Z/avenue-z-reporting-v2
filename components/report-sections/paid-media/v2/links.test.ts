import { describe, expect, test } from 'vitest'
import { csvHref, drillHref, grainHref } from './links'

const view = { dateRange: 'last_30_days', compareRange: 'previous_period', grain: 'week' as const }

describe('drillHref', () => {
  test('keeps the loader params and adds the view settings', () => {
    const p = new URLSearchParams(drillHref('?section=paid-media&subsection=meta', view).slice(1))
    expect(Object.fromEntries(p)).toEqual({
      section: 'paid-media', subsection: 'meta', dateRange: 'last_30_days', compareRange: 'previous_period', grain: 'week',
    })
  })
  test('omits compareRange when there is none', () => {
    const p = new URLSearchParams(drillHref('?section=paid-media&subsection=meta', { ...view, compareRange: null }).slice(1))
    expect(p.has('compareRange')).toBe(false)
  })
  test('the loader params win over a stale view setting of the same name', () => {
    const p = new URLSearchParams(drillHref('?section=paid-media&grain=month', view).slice(1))
    expect(p.get('grain')).toBe('week')
  })
})

describe('grainHref', () => {
  test('writes grain and keeps the section and range', () => {
    const p = new URLSearchParams(grainHref('month', { dateRange: 'last_7_days', compareRange: null }).slice(1))
    expect(Object.fromEntries(p)).toEqual({ section: 'paid-media', dateRange: 'last_7_days', grain: 'month' })
  })
})

describe('csvHref', () => {
  test('carries the page params the route reads', () => {
    const href = csvHref('acme', 'breakdown', { dateRange: 'last_30_days', compareRange: null, grain: 'week' }, { channel: 'meta', level: 'ad_set', campaign: 'c1' })
    const u = new URL(href, 'https://x.test')
    expect(u.pathname).toBe('/api/paid-media/csv')
    expect(Object.fromEntries(u.searchParams)).toEqual({ client: 'acme', table: 'breakdown', dateRange: 'last_30_days', grain: 'week', channel: 'meta', level: 'ad_set', campaign: 'c1' })
  })
})
