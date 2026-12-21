/**
 * Verifies a Shopify webhook delivery. The signature is HMAC-SHA256 over the raw body with the app's client secret,
 * base64, in X-Shopify-Hmac-Sha256. Pass the bytes as received: decoding them first (Request.text()) drops a byte order
 * mark and replaces invalid UTF-8, so the signature would no longer match. The shop, topic and time come from headers, which the signature does NOT cover, so
 * they are checked strictly here (the shop against isValidShop, the time as a UTC ISO date that is not in the future).
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { isValidShop } from '@/lib/shopify/oauth'

/** Clock skew allowed on X-Shopify-Triggered-At. A later time would out-rank a real reinstall in installs.ts. */
const MAX_FUTURE_MS = 5 * 60_000
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/

export function readWebhook(headers: Headers, rawBody: Uint8Array | string, secret: string):
  { topic: string; shop: string; triggeredAt: Date } | null {
  if (!secret) return null
  const given = headers.get('x-shopify-hmac-sha256')
  if (!given) return null
  const hmac = createHmac('sha256', secret)
  const expected = (typeof rawBody === 'string' ? hmac.update(rawBody, 'utf8') : hmac.update(rawBody)).digest()
  const sent = Buffer.from(given, 'base64')
  // A length check first: timingSafeEqual throws on buffers of different lengths.
  if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) return null

  const topic = headers.get('x-shopify-topic')
  const shop = headers.get('x-shopify-shop-domain')
  const at = headers.get('x-shopify-triggered-at')
  if (!topic || !shop || !isValidShop(shop) || !at || !ISO_UTC.test(at)) return null
  // The time and the delivery id are unsigned headers, so neither an age limit nor a delivery-id store would stop a
  // replay, and an age limit would refuse Shopify's own retries. Only a future time is refused (see MAX_FUTURE_MS).
  const triggeredAt = new Date(at)
  if (Number.isNaN(triggeredAt.getTime()) || triggeredAt.getTime() > Date.now() + MAX_FUTURE_MS) return null
  return { topic, shop, triggeredAt }
}
