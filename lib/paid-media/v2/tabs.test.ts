import { expect, test } from 'vitest'
import { PAID_MEDIA_SUBSECTIONS } from '@/lib/constants'
import type { PaidMediaConfig } from '@/lib/db/schema'
import { paidMediaTabs, usesPaidMediaV2 } from './tabs'

const cfg = (over: Partial<PaidMediaConfig> = {}): PaidMediaConfig => ({
  channels: ['meta', 'google-ads', 'snapchat'], attributionSource: 'triple_whale', shopTotalsSource: 'triple_whale', internalOnly: false, ...over,
})
const today = PAID_MEDIA_SUBSECTIONS.map(({ id, label }) => ({ id, label }))

test('renaissance_unchanged: no config gives today\'s list, unfiltered, for both audiences', () => {
  for (const a of ['internal', 'portal'] as const) {
    expect(paidMediaTabs({ paidMediaConfig: null, hiddenReports: [] }, a)).toEqual(today)
    expect(usesPaidMediaV2({ paidMediaConfig: null }, a)).toBe(false)
  }
  // Both sidebars mapped PAID_MEDIA_SUBSECTIONS unfiltered before this branch; a hidden tab still lists (only exportablePages filters).
  for (const a of ['internal', 'portal'] as const) {
    expect(paidMediaTabs({ paidMediaConfig: null, hiddenReports: ['meta'] }, a)).toEqual(today)
  }
  expect(paidMediaTabs({ paidMediaConfig: cfg({ internalOnly: true }), hiddenReports: ['meta'] }, 'portal')).toEqual(today)
})

test('colourpop_internal: built channels only, Snapchat not built in phase 1', () => {
  expect(paidMediaTabs({ paidMediaConfig: cfg(), hiddenReports: [] }, 'internal')).toEqual([
    { id: null, label: 'Executive Summary' }, { id: 'meta', label: 'Meta' }, { id: 'google-ads', label: 'Google Ads' },
  ])
})

test('a channel missing from the config has no tab; the Executive Summary always shows', () => {
  expect(paidMediaTabs({ paidMediaConfig: cfg({ channels: ['google-ads'] }), hiddenReports: [] }, 'internal').map((t) => t.id)).toEqual([null, 'google-ads'])
  expect(paidMediaTabs({ paidMediaConfig: cfg({ channels: [] }), hiddenReports: [] }, 'internal').map((t) => t.id)).toEqual([null])
})

test('hidden_tab: hiddenReports drops that tab', () => {
  expect(paidMediaTabs({ paidMediaConfig: cfg(), hiddenReports: ['google-ads'] }, 'internal').map((t) => t.id)).toEqual([null, 'meta'])
})

test('internal_only_portal: internalOnly gives today\'s list in the portal, the new tabs internally', () => {
  const c = cfg({ internalOnly: true })
  expect(paidMediaTabs({ paidMediaConfig: c, hiddenReports: [] }, 'portal')).toEqual(today)
  expect(usesPaidMediaV2({ paidMediaConfig: c }, 'portal')).toBe(false)
  expect(usesPaidMediaV2({ paidMediaConfig: c }, 'internal')).toBe(true)
  expect(usesPaidMediaV2({ paidMediaConfig: cfg() }, 'portal')).toBe(true)
})
