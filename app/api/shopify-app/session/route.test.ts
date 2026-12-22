// @vitest-environment node
import { SignJWT } from 'jose'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const recordOpen = vi.hoisted(() => vi.fn())
vi.mock('@/lib/shopify-app/installs', () => ({ recordOpen }))

import { POST } from './route'

const SECRET = 'made-up-client-secret-for-tests'
const CLIENT_ID = 'made-up-client-id'
const SHOP = 'test-store.myshopify.com'

const ISSUED = Math.floor(Date.now() / 1000) - 5

function token(shop = SHOP) {
  const now = Math.floor(Date.now() / 1000)
  return new SignJWT({ dest: `https://${shop}`, sub: '1' }).setProtectedHeader({ alg: 'HS256' })
    .setIssuer(`https://${shop}/admin`).setAudience(CLIENT_ID).setExpirationTime(now + 60).setNotBefore(now - 5).setIssuedAt(ISSUED)
    .sign(new TextEncoder().encode(SECRET))
}
const req = (headers: Record<string, string> = {}, url = 'http://localhost/api/shopify-app/session', body?: string) =>
  new Request(url, { method: 'POST', headers, body })

beforeEach(() => {
  vi.stubEnv('SHOPIFY_APP_CLIENT_ID', CLIENT_ID)
  vi.stubEnv('SHOPIFY_APP_CLIENT_SECRET', SECRET)
  recordOpen.mockReset().mockResolvedValue({ linked: true })
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('no or bad token', () => {
  const cases: [string, Record<string, string>][] = [
    ['no header', {}],
    ['not a bearer header', { authorization: 'Basic abc' }],
    ['empty bearer', { authorization: 'Bearer ' }],
    ['garbage', { authorization: 'Bearer nope' }],
  ]
  test.each(cases)('%s: 401, retry header, nothing recorded', async (_n, headers) => {
    const res = await POST(req(headers))
    expect(res.status).toBe(401)
    expect(res.headers.get('X-Shopify-Retry-Invalid-Session-Request')).toBe('1')
    expect(recordOpen).not.toHaveBeenCalled()
  })
})

test('valid token: records the shop and the issue time from the token, ignoring any shop in the body or query', async () => {
  const res = await POST(req(
    { authorization: `Bearer ${await token()}`, 'x-shopify-shop-domain': 'evil.myshopify.com', 'content-type': 'application/json' },
    'http://localhost/api/shopify-app/session?shop=evil.myshopify.com',
    JSON.stringify({ shop: 'evil.myshopify.com' }),
  ))
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ linked: true })
  expect(recordOpen).toHaveBeenCalledTimes(1)
  expect(recordOpen).toHaveBeenCalledWith(SHOP, new Date(ISSUED * 1000))
})

test('an unlinked store reports linked: false', async () => {
  recordOpen.mockResolvedValue({ linked: false })
  const res = await POST(req({ authorization: `Bearer ${await token()}` }))
  expect(await res.json()).toEqual({ linked: false })
})

test('database down: 500 and one log line with the shop, never the token', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  recordOpen.mockRejectedValue(new Error('connection refused'))
  const t = await token()
  const res = await POST(req({ authorization: `Bearer ${t}` }))
  expect(res.status).toBe(500)
  expect(err).toHaveBeenCalledTimes(1)
  const line = err.mock.calls.flat().join(' ')
  expect(line).toContain(SHOP)
  expect(line).not.toContain(t)
  expect(line).not.toContain(SECRET)
  expect(JSON.stringify(await res.json())).not.toContain(t)
})

test.each(['SHOPIFY_APP_CLIENT_ID', 'SHOPIFY_APP_CLIENT_SECRET'])('missing %s: 500 and a log line naming it', async (name) => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubEnv(name, '')
  const res = await POST(req({ authorization: `Bearer ${await token()}` }))
  expect(res.status).toBe(500)
  expect(err.mock.calls.flat().join(' ')).toContain(name)
  expect(recordOpen).not.toHaveBeenCalled()
})
