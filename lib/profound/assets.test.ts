import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/cache', () => ({ cached: (_v: string, _n: string, fn: unknown) => fn }))
vi.mock('./client', async (orig) => ({ ...(await orig<typeof import('./client')>()), profoundGet: vi.fn() }))

import { profoundGet } from './client'
import { assetDomains, getProfoundAssets, type ProfoundAsset } from './assets'

const asset = (website: string | null, alternateDomains: string[] = []): ProfoundAsset => ({ name: 'A', website, alternateDomains, isOwned: false })

// Final review M5: Profound stores websites as typed, so they are normalised to a bare host before matching hostnames.
describe('assetDomains', () => {
  it('strips the protocol, path and query and lowercases', () => {
    expect(assetDomains(asset('https://AvenueZ.com/about?x=1'))).toEqual(['avenuez.com'])
  })
  it('strips a port and a trailing dot', () => {
    expect(assetDomains(asset('avenuez.com:443'))).toEqual(['avenuez.com'])
    expect(assetDomains(asset('avenuez.com.'))).toEqual(['avenuez.com'])
  })
  // Security review ruling: parsed with the URL API; never a suffix key a whole TLD would match.
  it('drops a host with no dot or a leading dot, and anything unparseable', () => {
    expect(assetDomains(asset('com'))).toEqual([])
    expect(assetDomains(asset('.avenuez.com'))).toEqual([])
    expect(assetDomains(asset('https://exa mple.com'))).toEqual([])
    expect(assetDomains(asset('co.uk'))).toEqual(['co.uk'])
  })
  it('strips credentials and an explicit port, and reads a protocol-relative host', () => {
    expect(assetDomains(asset('https://user@avenuez.com:8443/x'))).toEqual(['avenuez.com'])
    expect(assetDomains(asset('//avenuez.com/path'))).toEqual(['avenuez.com'])
  })
  it('normalises alternate domains too and drops empty entries', () => {
    expect(assetDomains(asset(null, ['http://Blog.AvenueZ.com/', '  ', 'https://']))).toEqual(['blog.avenuez.com'])
  })
})

describe('assetDomains www handling', () => {
  const a = (website: string) => ({ name: 'x', website, alternateDomains: [], isOwned: false })
  it('strips a leading www. and never lets www.com become the key com', () => {
    expect(assetDomains(a('www.com'))).toEqual([])
    expect(assetDomains(a('www.avenuez.com'))).toEqual(['avenuez.com'])
    expect(assetDomains(a('https://www.avenuez.com/x'))).toEqual(['avenuez.com'])
  })
})

// Test-gap hunt (slice 2): the assets fetch maps Profound's fields. The owned flag decides "you" when no brand name is set, and
// alternate domains count toward citation share.
describe('getProfoundAssets', () => {
  it('maps every field from the category assets call', async () => {
    vi.mocked(profoundGet).mockResolvedValue([
      { id: 'a1', name: 'Avenue Z', website: 'avenuez.com', alternate_domains: ['avenuez.co'], is_owned: true, created_at: '', logo_url: null },
      { id: 'a2', name: 'iPullRank', website: null, alternate_domains: null, is_owned: false, created_at: '', logo_url: null },
    ])
    expect(await getProfoundAssets('cat1')).toEqual([
      { name: 'Avenue Z', website: 'avenuez.com', alternateDomains: ['avenuez.co'], isOwned: true },
      { name: 'iPullRank', website: null, alternateDomains: [], isOwned: false },
    ])
    expect(profoundGet).toHaveBeenCalledWith('/v1/org/categories/cat1/assets')
  })
})
