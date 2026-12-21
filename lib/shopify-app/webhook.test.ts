// @vitest-environment node
import { createHmac } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { readWebhook } from './webhook'

const SECRET = 'made-up-client-secret-for-tests'
const BODY = '{"shop_domain":"test-store.myshopify.com"}'
const sign = (body: string, secret = SECRET) => createHmac('sha256', secret).update(body, 'utf8').digest('base64')
const when = () => new Date(Date.now() - 60_000).toISOString()
function headers(over: Record<string, string | null> = {}, body = BODY) {
  const h: Record<string, string | null> = {
    'x-shopify-hmac-sha256': sign(body),
    'x-shopify-topic': 'app/uninstalled',
    'x-shopify-shop-domain': 'test-store.myshopify.com',
    'x-shopify-triggered-at': when(),
    ...over,
  }
  const out = new Headers()
  for (const [k, v] of Object.entries(h)) if (v !== null) out.set(k, v)
  return out
}

describe('readWebhook', () => {
  test('raw bytes are signed as they are, not decoded first', () => {
    // An invalid UTF-8 byte: decoding turns it into U+FFFD, three different bytes.
    const raw = Buffer.from([0x7b, 0xff, 0x7d])
    const sig = createHmac('sha256', SECRET).update(raw).digest('base64')
    expect(readWebhook(headers({ 'x-shopify-hmac-sha256': sig }), raw, SECRET)).not.toBeNull()
    expect(readWebhook(headers({ 'x-shopify-hmac-sha256': sig }), raw.toString('utf8'), SECRET)).toBeNull()
  })

  test('a correct X-Shopify-Hmac-Sha256 over the raw body is accepted', () => {
    const r = readWebhook(headers(), BODY, SECRET)
    expect(r).toMatchObject({ topic: 'app/uninstalled', shop: 'test-store.myshopify.com' })
    expect(r?.triggeredAt).toBeInstanceOf(Date)
  })

  test.each([
    ['wrong secret', () => readWebhook(headers({ 'x-shopify-hmac-sha256': sign(BODY, 'other') }), BODY, SECRET)],
    ['body changed by one byte', () => readWebhook(headers(), BODY + ' ', SECRET)],
    ['header missing', () => readWebhook(headers({ 'x-shopify-hmac-sha256': null }), BODY, SECRET)],
    ['signature of another length', () => readWebhook(headers({ 'x-shopify-hmac-sha256': 'abc' }), BODY, SECRET)],
    ['empty secret', () => readWebhook(headers({ 'x-shopify-hmac-sha256': sign(BODY, '') }), BODY, '')],
  ])('%s → null', (_n, run) => expect(run()).toBeNull())

  test.each([
    ['shop missing', { 'x-shopify-shop-domain': null }],
    ['shop not a myshopify domain', { 'x-shopify-shop-domain': 'evil.example.com' }],
    ['topic missing', { 'x-shopify-topic': null }],
    ['date missing', { 'x-shopify-triggered-at': null }],
    ['date not a date', { 'x-shopify-triggered-at': 'yesterday' }],
    ['date without a time zone', { 'x-shopify-triggered-at': '2026-11-26T12:34:56' }],
    ['date in the future', { 'x-shopify-triggered-at': new Date(Date.now() + 3_600_000).toISOString() }],
  ])('a valid signature with %s → null', (_n, over) => {
    expect(readWebhook(headers(over), BODY, SECRET)).toBeNull()
  })

  test('a date a few seconds ahead (clock skew) is accepted', () => {
    expect(readWebhook(headers({ 'x-shopify-triggered-at': new Date(Date.now() + 30_000).toISOString() }), BODY, SECRET)).not.toBeNull()
  })
})
