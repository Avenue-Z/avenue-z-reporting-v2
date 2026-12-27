// @vitest-environment node
import { createHmac } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const markUninstalled = vi.hoisted(() => vi.fn())
const requestRedact = vi.hoisted(() => vi.fn())
vi.mock('@/lib/shopify-app/installs', () => ({ markUninstalled, requestRedact }))

import { POST } from './route'

const SECRET = 'made-up-client-secret-for-tests'
const SHOP = 'test-store.myshopify.com'
const sign = (body: string) => createHmac('sha256', SECRET).update(body, 'utf8').digest('base64')
const AT = new Date(Date.now() - 60_000).toISOString()

function req(topic: string, body: object | string = topic === 'app/uninstalled' ? { myshopify_domain: SHOP } : { shop_domain: SHOP }, over: Record<string, string> = {}, signWith?: string) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body)
  return new Request('http://localhost/api/shopify-app/webhooks', {
    method: 'POST',
    headers: {
      'x-shopify-hmac-sha256': signWith ?? sign(raw), 'x-shopify-topic': topic,
      'x-shopify-shop-domain': SHOP, 'x-shopify-triggered-at': AT, ...over,
    },
    body: raw,
  })
}

let log: ReturnType<typeof vi.spyOn>
let err: ReturnType<typeof vi.spyOn>
const logged = () => [...log.mock.calls, ...err.mock.calls].flat().join(' ')

beforeEach(() => {
  vi.stubEnv('SHOPIFY_APP_CLIENT_SECRET', SECRET)
  markUninstalled.mockReset().mockResolvedValue(undefined)
  requestRedact.mockReset().mockResolvedValue(true)
  log = vi.spyOn(console, 'log').mockImplementation(() => {})
  err = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('signature', () => {
  test('bad signature: 401 and no database call', async () => {
    const res = await POST(req('app/uninstalled', undefined, {}, 'AAAA'))
    expect(res.status).toBe(401)
    expect(markUninstalled).not.toHaveBeenCalled()
    expect(requestRedact).not.toHaveBeenCalled()
  })
  test('missing secret: 500 naming the variable, no database call', async () => {
    vi.stubEnv('SHOPIFY_APP_CLIENT_SECRET', '')
    const res = await POST(req('app/uninstalled'))
    expect(res.status).toBe(500)
    expect(logged()).toContain('SHOPIFY_APP_CLIENT_SECRET')
    expect(markUninstalled).not.toHaveBeenCalled()
  })
})

describe('raw bytes', () => {
  // The signature covers the bytes Shopify sent, so the body must not be decoded before it is checked: text() drops a
  // leading byte order mark and replaces invalid UTF-8.
  test.each([['a byte order mark', [0xef, 0xbb, 0xbf, 0x7b, 0x7d]], ['an invalid UTF-8 byte', [0x7b, 0xff, 0x7d]]])(
    'a body with %s, signed over its bytes: accepted', async (_n, bytes) => {
      const raw = Buffer.from(bytes)
      const res = await POST(new Request('http://localhost/api/shopify-app/webhooks', {
        method: 'POST',
        headers: {
          'x-shopify-hmac-sha256': createHmac('sha256', SECRET).update(raw).digest('base64'), 'x-shopify-topic': 'customers/redact',
          'x-shopify-shop-domain': SHOP, 'x-shopify-triggered-at': AT,
        },
        body: raw,
      }))
      expect(res.status).toBe(200)
    })
})

describe('topics', () => {
  test('app/uninstalled calls markUninstalled(shop, X-Shopify-Triggered-At)', async () => {
    const res = await POST(req('app/uninstalled'))
    expect(res.status).toBe(200)
    expect(markUninstalled).toHaveBeenCalledWith(SHOP, new Date(AT))
    expect(requestRedact).not.toHaveBeenCalled()
  })
  test('shop/redact calls requestRedact(shop, X-Shopify-Triggered-At)', async () => {
    const res = await POST(req('shop/redact'))
    expect(res.status).toBe(200)
    expect(requestRedact).toHaveBeenCalledWith(SHOP, new Date(AT))
    expect(markUninstalled).not.toHaveBeenCalled()
    expect(logged()).toBe('')
  })
  test('shop/redact that did not apply: still 200, and one line with the topic and shop only', async () => {
    requestRedact.mockResolvedValue(false)
    const res = await POST(req('shop/redact', { shop_id: 991122, shop_domain: SHOP }))
    expect(res.status).toBe(200)
    expect(log.mock.calls).toEqual([[`[shopify-app] shop/redact for ${SHOP} ignored`]])
    expect(err).not.toHaveBeenCalled()
  })
  test.each(['customers/data_request', 'customers/redact'])('%s: 200, logs topic and shop, and no part of the body', async (topic) => {
    const body = { shop_domain: SHOP, customer: { email: 'jane.doe@example.com', first_name: 'Janeunique' }, orders_requested: [991122] }
    const res = await POST(req(topic, body))
    expect(res.status).toBe(200)
    expect(logged()).toContain(topic)
    expect(logged()).toContain(SHOP)
    for (const leak of ['jane.doe', 'Janeunique', '991122', 'orders_requested', 'first_name']) expect(logged()).not.toContain(leak)
    expect(markUninstalled).not.toHaveBeenCalled()
    expect(requestRedact).not.toHaveBeenCalled()
  })
  test('an unknown topic: 200 and a log line', async () => {
    const res = await POST(req('orders/create'))
    expect(res.status).toBe(200)
    expect(logged()).toContain('orders/create')
  })
  test('running the same delivery twice gives the same answer', async () => {
    expect((await POST(req('app/uninstalled'))).status).toBe(200)
    expect((await POST(req('app/uninstalled'))).status).toBe(200)
  })
})

describe('shop cross-check (headers are not signed, the body is)', () => {
  // A signed body that does not match is Shopify's own and will not change on a retry, so it is acknowledged and nothing
  // is changed (a 401 would only make Shopify retry the same body for 4 hours).
  test('a mismatched signed body is logged with the topic and shop only', async () => {
    await POST(req('app/uninstalled', { myshopify_domain: 'other-store.myshopify.com', email: 'owner@example.com' }))
    expect(logged()).toContain(`app/uninstalled for ${SHOP} does not match its signed body`)
    expect(logged()).not.toContain('owner@example.com')
    expect(logged()).not.toContain('other-store')
  })

  test('shop/redact whose signed body names another shop: 200, no database call', async () => {
    const res = await POST(req('shop/redact', { shop_domain: 'other-store.myshopify.com' }))
    expect(res.status).toBe(200)
    expect(requestRedact).not.toHaveBeenCalled()
  })
  test('app/uninstalled whose signed body names another shop: 200, no database call', async () => {
    const res = await POST(req('app/uninstalled', { myshopify_domain: 'other-store.myshopify.com' }))
    expect(res.status).toBe(200)
    expect(markUninstalled).not.toHaveBeenCalled()
  })
  test.each([['not json', 'not json'], ['a JSON array', '[]'], ['JSON null', 'null']])('app/uninstalled with %s: 200, no database call', async (_n, body) => {
    expect((await POST(req('app/uninstalled', body))).status).toBe(200)
    expect(markUninstalled).not.toHaveBeenCalled()
  })
  test.each([['absent', { id: 1 }], ['null', { myshopify_domain: null }], ['mismatched', { myshopify_domain: 'other-store.myshopify.com' }]])(
    'app/uninstalled with myshopify_domain %s: 200, no database call', async (_n, body) => {
      expect((await POST(req('app/uninstalled', body))).status).toBe(200)
      expect(markUninstalled).not.toHaveBeenCalled()
    })
  test.each(['customers/redact', 'customers/data_request', 'orders/create'])('%s with a signed body that is not a JSON object: still 200', async (topic) => {
    for (const body of ['not json', '[]', 'null']) expect((await POST(req(topic, body))).status).toBe(200)
  })
  test.each([['customers/redact payload', { shop_domain: SHOP, shop_id: 1, customer: { id: 7 } }], ['customers/data_request payload', { shop_domain: SHOP, customer: {}, orders_requested: [] }]])(
    'shop/redact carrying a %s: 200, no database call', async (_n, body) => {
      expect((await POST(req('shop/redact', body))).status).toBe(200)
      expect(requestRedact).not.toHaveBeenCalled()
    })
  test('shop/redact with exactly shop_id and shop_domain: processed', async () => {
    expect((await POST(req('shop/redact', { shop_id: 1, shop_domain: SHOP }))).status).toBe(200)
    expect(requestRedact).toHaveBeenCalled()
  })
  test('app/uninstalled with a matching myshopify_domain: processed', async () => {
    expect((await POST(req('app/uninstalled', { myshopify_domain: SHOP.toUpperCase() }))).status).toBe(200)
    expect(markUninstalled).toHaveBeenCalled()
  })
  test.each([
    ['not json', 'not json'],
    ['a JSON array', '[]'],
    ['a missing shop_domain', { shop_id: 1 }],
    ['an app/uninstalled-shaped body', { myshopify_domain: SHOP }],
    ['a shop_domain that is not a string', { shop_domain: 5 }],
  ])('shop/redact with %s: 200, no database call', async (_n, body) => {
    expect((await POST(req('shop/redact', body))).status).toBe(200)
    expect(requestRedact).not.toHaveBeenCalled()
  })
})

describe('the topic header is unsigned', () => {
  test('control characters the Headers class accepts are removed before the topic is logged', async () => {
    const res = await POST(req('weird\u0001to\tpic\u007f', '{}'))
    expect(res.status).toBe(200)
    expect(logged()).toContain('ignored webhook weirdtopic for')
  })
  test('a long topic is cut to 64 characters in the log', async () => {
    expect((await POST(req('a'.repeat(200)))).status).toBe(200)
    expect(logged()).toContain('a'.repeat(64) + ' for')
  })
})

describe('database failure', () => {
  test.each([['app/uninstalled', markUninstalled], ['shop/redact', requestRedact]])('%s: 500, so Shopify retries, no error text logged', async (topic, fn) => {
    fn.mockRejectedValue(new Error('select secret_column from installs'))
    const res = await POST(req(topic))
    expect(res.status).toBe(500)
    expect(logged()).not.toContain('secret_column')
    expect(logged()).toContain(SHOP)
  })
})
