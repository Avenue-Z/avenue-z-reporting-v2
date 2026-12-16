import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// A named client's Sentiment Insights card uses only its own row. The env category and brand belong to another client,
// and peec_your_brand is the brand Profound is asked about, so a client moved off Peec must keep it set.
vi.mock('@/lib/cache', () => ({ cached: (_v: string, _f: string, impl: unknown) => impl }))
const getClientBySlug = vi.fn()
vi.mock('@/lib/db/queries', () => ({ getClientBySlug: (s: string) => getClientBySlug(s) }))
const profoundPost = vi.fn(async () => ({ data: [] }))
vi.mock('./client', async (orig) => ({ ...(await orig<object>()), profoundPost: (...a: unknown[]) => profoundPost(...(a as [])), getCategoryId: async () => 'ENV_CATEGORY' }))

import { getProfoundSentiment } from './sentiment'

beforeEach(() => {
  vi.stubEnv('PROFOUND_AI_YOUR_BRAND', 'Env Brand')
  vi.stubEnv('PEEC_AI_YOUR_BRAND', 'Env Brand')
  profoundPost.mockClear()
})
afterEach(() => { vi.unstubAllEnvs(); getClientBySlug.mockReset() })

describe('Profound sentiment for a named client', () => {
  it('refuses without the client brand name instead of asking Profound about the env brand', async () => {
    getClientBySlug.mockResolvedValue({ slug: 'moved', peecCustomerProjectId: null, peecYourBrand: null, profoundCategoryId: 'cat1' })
    await expect(getProfoundSentiment('moved', 'last_30_days', null, null)).rejects.toThrow(/no brand name \(peec_your_brand\) configured for moved/)
    expect(profoundPost).not.toHaveBeenCalled()
  })

  it('refuses without a Profound category instead of using the env category', async () => {
    getClientBySlug.mockResolvedValue({ slug: 'no-profound', peecYourBrand: 'Mine', profoundCategoryId: null })
    await expect(getProfoundSentiment('no-profound', 'last_30_days', null, null)).rejects.toThrow(/no Profound category configured for no-profound/)
    expect(profoundPost).not.toHaveBeenCalled()
  })

  it('asks about the client own brand and category', async () => {
    getClientBySlug.mockResolvedValue({ slug: 'moved', peecCustomerProjectId: null, peecYourBrand: 'Mine', profoundCategoryId: 'cat1' })
    await getProfoundSentiment('moved', 'last_30_days', null, null).catch(() => {})
    const sent = JSON.stringify(profoundPost.mock.calls)
    expect(sent).toContain('cat1')
    expect(sent).not.toContain('ENV_CATEGORY')
    expect(sent).not.toContain('Env Brand')
  })
})
