// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { GET } from './route'

const req = (qs: string) => new Request(`https://reports.example.com/shopify-app${qs}`)

beforeEach(() => {
  vi.stubEnv('SHOPIFY_APP_CLIENT_ID', 'made-up-client-id')
  vi.stubEnv('SHOPIFY_APP_CLIENT_SECRET', 'made-up-client-secret')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('GET /shopify-app', () => {
  test('a valid shop gets the screen with that store in the frame header', async () => {
    const res = await GET(req('?shop=test-store.myshopify.com&host=abc&embedded=1'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-security-policy')).toBe(
      'frame-ancestors https://test-store.myshopify.com https://admin.shopify.com;',
    )
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8')
    const html = await res.text()
    expect(html).toContain('content="made-up-client-id"')
    expect(html).not.toContain('made-up-client-secret')
  })

  test.each(['', '?shop=', '?shop=evil.com', '?shop=a.myshopify.com.evil.com', '?shop=%22%3E%3Cscript%3E'])(
    'invalid or missing shop %j: 400 and frame-ancestors none',
    async (qs) => {
      const res = await GET(req(qs))
      expect(res.status).toBe(400)
      expect(res.headers.get('content-security-policy')).toBe("frame-ancestors 'none';")
      expect(await res.text()).not.toContain('script>')
    },
  )

  test('with two shop values the first one decides, and it must be valid', async () => {
    const res = await GET(req('?shop=evil.com&shop=test-store.myshopify.com'))
    expect(res.status).toBe(400)
  })

  test('a missing client id: 500, one log line naming the variable, still no framing, no secret read', async () => {
    vi.stubEnv('SHOPIFY_APP_CLIENT_ID', '')
    vi.stubEnv('SHOPIFY_APP_CLIENT_SECRET', '')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await GET(req('?shop=test-store.myshopify.com'))
    expect(res.status).toBe(500)
    expect(res.headers.get('content-security-policy')).toBe("frame-ancestors 'none';")
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(log).toHaveBeenCalledTimes(1)
    expect(String(log.mock.calls[0][0])).toContain('SHOPIFY_APP_CLIENT_ID')
    expect(String(log.mock.calls[0][0])).not.toContain('SECRET')
  })

  test('a missing client id is logged before the shop is looked at, so the operator sees it on any open', async () => {
    vi.stubEnv('SHOPIFY_APP_CLIENT_ID', '')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await GET(req('?shop=evil.com'))
    expect(res.status).toBe(500)
    expect(log).toHaveBeenCalledTimes(1)
  })
})
