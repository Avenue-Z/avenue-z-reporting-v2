import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Test-gap hunt (slice 2): the Peec roster drives section 02's colors, its "you" fallback (Peec's own flag) and Used as a
 * source % (each brand's domains). Only `fetch` is faked (plus the cache wrapper), so this runs the real getPeecRoster and
 * peecGet.
 */
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))

import { getPeecRoster } from './roster'

let urls: URL[]
beforeEach(() => {
  vi.stubEnv('PEEC_AI_CUSTOMER_TOKEN', 'skc-test')
  urls = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(new URL(url))
    return new Response(JSON.stringify({
      data: [
        { id: 'b1', name: 'Renaissance', domains: ['renaissancebenefits.com', 'tenncare.renaissancebenefits.com'], is_own: true, color: '#f59e0b' },
        { id: 'b2', name: 'Guardian', domains: ['guardianlife.com'], is_own: false },
        { id: 'b3', name: 'NoDomains', domains: null },
      ],
    }), { status: 200 })
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('getPeecRoster', () => {
  it('maps each brand with its own flag and domains; a missing list is no domains', async () => {
    expect(await getPeecRoster('or_test')).toEqual([
      { id: 'b1', name: 'Renaissance', isOwn: true, domains: ['renaissancebenefits.com', 'tenncare.renaissancebenefits.com'] },
      { id: 'b2', name: 'Guardian', isOwn: false, domains: ['guardianlife.com'] },
      { id: 'b3', name: 'NoDomains', isOwn: false, domains: [] },
    ])
  })

  it('asks the project for up to 1,000 brands in one call', async () => {
    await getPeecRoster('or_test')
    expect(urls).toHaveLength(1)
    expect(urls[0].pathname.endsWith('/brands')).toBe(true)
    expect(urls[0].searchParams.get('project_id')).toBe('or_test')
    expect(urls[0].searchParams.get('limit')).toBe('1000')
  })
})
