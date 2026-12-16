/**
 * The shared Shopify app's four webhooks (app/uninstalled, shop/redact, customers/data_request, customers/redact), one
 * public URL. Not behind the login: the credential is Shopify's HMAC signature over the raw body (lib/shopify-app/webhook.ts),
 * checked before anything touches the database. The app keeps no customer data, so the two customer topics are only
 * acknowledged. A body can hold customer names and emails, so nothing from it is ever logged: topic and shop only.
 * Every handler gives the same result when run twice, so delivery ids are not stored. A database failure is a 500 so
 * Shopify retries.
 */
import { NextResponse } from 'next/server'
import { markUninstalled, requestRedact } from '@/lib/shopify-app/installs'
import { readWebhook } from '@/lib/shopify-app/webhook'

export const dynamic = 'force-dynamic'

/** Shopify's webhook bodies are small; refuse a declared size far beyond that before reading it. */
const MAX_BODY_BYTES = 1_000_000

/** A header value made safe to log: control characters removed, at most 64 characters. */
function logSafe(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, 64)
}

/**
 * The header shop is unsigned, so it is checked against the signed body. shop/redact deletes, so it fails closed: the body
 * must be a JSON object whose shop_domain is present and equal to the header shop. app/uninstalled needs a JSON object, and
 * a myshopify_domain that is present must match; an absent one passes, because that field name is unconfirmed until
 * staging (the caller logs it). Every other topic acts on nothing and is 'ok' without parsing. Returns 'ok', 'missing' (uninstalled only) or 'reject'.
 */
function checkSignedShop(topic: string, shop: string, rawBody: string): 'ok' | 'missing' | 'reject' {
  if (topic !== 'shop/redact' && topic !== 'app/uninstalled') return 'ok'
  let body: unknown
  try { body = JSON.parse(rawBody) } catch { return 'reject' }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'reject'
  const rec = body as Record<string, unknown>
  const same = (v: unknown) => typeof v === 'string' && v.toLowerCase() === shop
  if (topic === 'shop/redact') return same(rec.shop_domain) ? 'ok' : 'reject'
  if (rec.myshopify_domain === undefined) return 'missing'
  return same(rec.myshopify_domain) ? 'ok' : 'reject'
}

export async function POST(req: Request) {
  const secret = process.env.SHOPIFY_APP_CLIENT_SECRET
  if (!secret) {
    console.error('[shopify-app] SHOPIFY_APP_CLIENT_SECRET is not set')
    return NextResponse.json({ error: 'Not configured' }, { status: 500 })
  }
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'Too large' }, { status: 413 })
  }

  const rawBody = await req.text()
  const hook = readWebhook(req.headers, rawBody, secret)
  if (!hook) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { shop, triggeredAt } = hook
  const topic = logSafe(hook.topic)

  const check = checkSignedShop(topic, shop, rawBody)
  if (check === 'reject') {
    console.error(`[shopify-app] webhook ${topic} for ${shop} does not match its signed body`)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  if (check === 'missing') console.log(`[shopify-app] ${topic} for ${shop}: body had no myshopify_domain to check`)

  try {
    if (topic === 'app/uninstalled') await markUninstalled(shop, triggeredAt)
    else if (topic === 'shop/redact') await requestRedact(shop, triggeredAt)
    else if (topic === 'customers/data_request' || topic === 'customers/redact') {
      console.log(`[shopify-app] ${topic} for ${shop}: nothing stored about customers`)
    } else {
      console.log(`[shopify-app] ignored webhook ${topic} for ${shop}`)
    }
    return NextResponse.json({ ok: true })
  } catch {
    // The error is left out of the log: it can carry the query text.
    console.error(`[shopify-app] could not handle ${topic} for ${shop}`)
    return NextResponse.json({ error: 'Could not handle the webhook' }, { status: 500 })
  }
}
