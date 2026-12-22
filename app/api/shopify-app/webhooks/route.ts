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

/** A header value made safe to log: control characters removed, at most 64 characters. */
function logSafe(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, 64)
}

/**
 * The header shop is unsigned, so it is checked against the signed body. Both topics that change a row fail closed:
 * shop/redact needs a JSON object whose shop_domain is present and equal to the header shop, with no `customer` key;
 * app/uninstalled needs a JSON object whose myshopify_domain is a string equal to the header shop (absent, null or
 * different changes nothing). Every other topic acts on nothing and passes without parsing.
 */
function signedShopMatches(topic: string, shop: string, rawBody: string): boolean {
  if (topic !== 'shop/redact' && topic !== 'app/uninstalled') return true
  let body: unknown
  try { body = JSON.parse(rawBody) } catch { return false }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const rec = body as Record<string, unknown>
  const same = (v: unknown) => typeof v === 'string' && v.toLowerCase() === shop
  // A signed customers/* body also carries shop_domain, so it must not pass as shop/redact: that payload is only
  // shop_id and shop_domain, never a customer.
  if (topic === 'shop/redact') return same(rec.shop_domain) && !('customer' in rec)
  return same(rec.myshopify_domain)
}

export async function POST(req: Request) {
  const secret = process.env.SHOPIFY_APP_CLIENT_SECRET
  if (!secret) {
    console.error('[shopify-app] SHOPIFY_APP_CLIENT_SECRET is not set')
    return NextResponse.json({ error: 'Not configured' }, { status: 500 })
  }

  // The signature covers the bytes as sent, so they are checked before any decoding.
  const rawBody = Buffer.from(await req.arrayBuffer())
  const hook = readWebhook(req.headers, rawBody, secret)
  if (!hook) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { shop, triggeredAt } = hook
  const topic = logSafe(hook.topic)

  if (!signedShopMatches(topic, shop, rawBody.toString('utf8'))) {
    // The body is Shopify's own (the signature passed) and a retry would send it unchanged, so it is acknowledged and
    // nothing is changed. A 401 would only make Shopify retry it for 4 hours.
    console.error(`[shopify-app] webhook ${topic} for ${shop} does not match its signed body; nothing changed`)
    return NextResponse.json({ ok: true, ignored: true })
  }

  try {
    if (topic === 'app/uninstalled') await markUninstalled(shop, triggeredAt)
    else if (topic === 'shop/redact') {
      // Ignored means the store looks live, or has no row: worth a line, since nothing will be deleted.
      if (!(await requestRedact(shop, triggeredAt))) console.log(`[shopify-app] ${topic} for ${shop} ignored`)
    } else if (topic === 'customers/data_request' || topic === 'customers/redact') {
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
