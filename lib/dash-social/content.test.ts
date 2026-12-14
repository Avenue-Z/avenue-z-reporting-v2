import { expect, test } from 'vitest'
import { DashSocialClient } from './client'

function captureClient() {
  const urls: string[] = []
  const fetchImpl = (async (url: string) => {
    urls.push(String(url))
    return new Response(JSON.stringify({ data: { content: [] } }), { status: 200 })
  }) as unknown as typeof fetch
  return { client: new DashSocialClient({ token: 't', fetchImpl }), urls }
}

test('getContent sends an explicit limit', async () => {
  const { client, urls } = captureClient()
  await client.getContent({ brandId: 26952, channel: 'INSTAGRAM', metric: 'TOTAL_ENGAGEMENTS', startDate: '2026-06-01', endDate: '2026-06-30', limit: 500 })
  expect(urls[0]).toContain('limit=500')
})

test('getContent does NOT send aggregate_by (returns 0 items on CONTENT)', async () => {
  const { client, urls } = captureClient()
  await client.getContent({ brandId: 26952, channel: 'INSTAGRAM', metric: 'TOTAL_ENGAGEMENTS', startDate: '2026-06-01', endDate: '2026-06-30', limit: 500 })
  expect(urls[0]).not.toContain('aggregate_by')
})

test('getContent sets report_type=CONTENT and the single channel + metric', async () => {
  const { client, urls } = captureClient()
  await client.getContent({ brandId: 26952, channel: 'LINKEDIN', metric: 'ENGAGEMENTS_BY_POST', startDate: '2026-06-01', endDate: '2026-06-30', limit: 500 })
  expect(urls[0]).toContain('report_type=CONTENT')
  expect(urls[0]).toContain('channels=LINKEDIN')
  expect(urls[0]).toContain('metrics=ENGAGEMENTS_BY_POST')
})

// YouTube tab (spec 2026-12-14-youtube-tab-design.md 4.5): sortOrder is optional and left out when unset, so every existing
// CONTENT request (and the lock key built from its params) is byte for byte the same.
test('getContent without sortOrder builds exactly the URL it always has', async () => {
  const { client, urls } = captureClient()
  await client.getContent({ brandId: 26952, channel: 'INSTAGRAM', metric: 'TOTAL_ENGAGEMENTS', startDate: '2026-06-01', endDate: '2026-06-30', limit: 500 })
  expect(urls[0].split('?')[1]).toBe('brand_ids=26952&channels=INSTAGRAM&metrics=TOTAL_ENGAGEMENTS&report_type=CONTENT&start_date=2026-06-01&end_date=2026-06-30&limit=500')
})

test('getContent with sortOrder adds sort_order', async () => {
  const { client, urls } = captureClient()
  await client.getContent({ brandId: 26952, channel: 'YOUTUBE', metric: 'TOTAL_VIDEO_VIEWS', startDate: '2026-11-01T04:00:00Z', endDate: '2026-11-30T04:00:00Z', limit: 500, sortOrder: 'DESC' })
  expect(new URL(urls[0]).searchParams.get('sort_order')).toBe('DESC')
})
