import { describe, expect, test } from 'vitest'
import { clockFor } from '../reporting-months'
import { imageAccess, type ImageForAccess } from './image-access'

// Spec 2026-12-06-client-months-from-design.md, section 10. Its own file because #659 appends to image-access.test.ts.
// Made-up client. December 2026 opens on Tuesday 2027-01-12. No socialListening.firstMonth here (review R2-3).
const CLOCK = clockFor(new Date('2027-01-12T15:00:00Z'))
const FROM = { firstMonth: '2026-08', clientMonths: 3, clientFromMonth: '2026-09' }
const WITHOUT = { firstMonth: '2026-08', clientMonths: 3 }
const client = (reportingMonths: Record<string, unknown>) => ({
  id: 'c1', slug: 'a-client', hiddenReports: [] as string[], enabledReports: ['organic-social'],
  dashSocialConfig: { brandId: 1, reportingMonths, socialListening: { enabled: true, brandTopic: 'Made Up Brand' } } as unknown,
})
const img = (month: string, reportingMonths: Record<string, unknown>): ImageForAccess => ({
  post: { id: 'p1', clientId: 'c1', month, status: 'approved', replacedAt: null, deletedAt: null },
  client: client(reportingMonths),
})
const VIEWER = { role: 'CLIENT_VIEWER', clientSlug: 'a-client' }

describe('Social Listening images and clientFromMonth', () => {
  test('with clientFromMonth a client loads September in January; August never', () => {
    expect(imageAccess(VIEWER, img('2026-09', FROM), CLOCK)).toBe(true)
    expect(imageAccess(VIEWER, img('2026-12', FROM), CLOCK)).toBe(true)
    expect(imageAccess(VIEWER, img('2026-08', FROM), CLOCK)).toBe(false)
  })
  test('without it, clientMonths: 3 refuses September on that clock', () => {
    expect(imageAccess(VIEWER, img('2026-09', WITHOUT), CLOCK)).toBe(false)
    expect(imageAccess(VIEWER, img('2026-10', WITHOUT), CLOCK)).toBe(true)
  })
})
