// lib/organic-social/youtube/tab-list.test.ts
// Spec 4.1 and 4.6: the YouTube tab is offered by hasYoutubeTab on a full row, and by youtubeTab on the portal's trimmed
// record. Naming youtube in the allowlist alone never offers it.
import { expect, test } from 'vitest'
import { organicSocialSubsections, resolveOrganicSubsection } from '@/lib/constants'
import { toPortalSidebarClient } from '@/lib/portal/sidebar-client'
import type { Client } from '@/lib/db/schema'

const row = (dsc: Record<string, unknown>, hidden: string[] = []) =>
  ({ slug: 'c', name: 'C', logoUrl: null, enabledReports: [], hiddenReports: hidden, dashSocialConfig: { brandId: 1, ...dsc } } as unknown as Client)
const ON = { channels: ['instagram', 'facebook', 'youtube'], reportingMonths: { firstMonth: '2026-08' }, designFrom: '2026-11' }
const tabs = (c: Parameters<typeof organicSocialSubsections>[0]) => organicSocialSubsections(c).map((s) => s.id)

test('offered: YouTube is the last platform tab, after TikTok, labelled YouTube', () => {
  expect(tabs(row(ON))).toEqual([null, 'organic-influencer', 'organic-instagram', 'organic-facebook', 'organic-youtube'])
  expect(tabs(row({ ...ON, channels: ['instagram', 'tiktok', 'youtube'] }))).toEqual([null, 'organic-influencer', 'organic-instagram', 'organic-tiktok', 'organic-youtube'])
  expect(resolveOrganicSubsection(row(ON), 'organic-youtube')).toEqual({ id: 'organic-youtube', label: 'YouTube', channel: 'YOUTUBE' })
})

test('not offered without reporting months or a valid designFrom, even with youtube in the allowlist', () => {
  expect(tabs(row({ channels: ON.channels, designFrom: '2026-11' }))).not.toContain('organic-youtube')
  expect(tabs(row({ channels: ON.channels, reportingMonths: ON.reportingMonths }))).not.toContain('organic-youtube')
  expect(tabs(row({ ...ON, designFrom: 'soon' }))).not.toContain('organic-youtube')
  // A URL for it falls back to the first tab.
  expect(resolveOrganicSubsection(row({ channels: ON.channels }), 'organic-youtube').id).toBeNull()
})

test('a client can hide it like any tab', () => {
  expect(tabs(row(ON, ['organic-youtube']))).not.toContain('organic-youtube')
})

test('no allowlist or one without youtube: never offered (Renaissance and every client today)', () => {
  expect(tabs(row({ reportingMonths: ON.reportingMonths, designFrom: '2026-11' }))).not.toContain('organic-youtube')
  expect(tabs(row({ ...ON, channels: ['instagram', 'facebook'] }))).not.toContain('organic-youtube')
})

test('the portal record carries youtubeTab only when the tab is offered, and the trimmed record then offers it', () => {
  const on = toPortalSidebarClient(row(ON))
  expect(on.youtubeTab).toBe(true)
  expect(tabs(on)).toContain('organic-youtube')
  const off = toPortalSidebarClient(row({ ...ON, designFrom: undefined }))
  expect(off).not.toHaveProperty('youtubeTab')
  expect(tabs(off)).not.toContain('organic-youtube')
  expect(toPortalSidebarClient(row({ reportingMonths: ON.reportingMonths }))).not.toHaveProperty('youtubeTab')
})
