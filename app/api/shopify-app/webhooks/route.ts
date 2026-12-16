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

/**
 * The shop named inside the signed body, for the topics that carry one (shop/redact: shop_domain; app/uninstalled: the
 * shop object's myshopify_domain). The header is unsigned, so a replayed body with another shop in the header is caught here.
 */
function signedShop(topic: string, rawBody: string): string | null {
  const key = topic === 'shop/redact' ? 'shop_domain' : topic === 'app/uninstalled' ? 'myshopify_domain' : null
  if (!key) return null
  try {
    const value = (JSON.parse(rawBody) as Record<string, unknown> | null)?.[key]
    return typeof value === 'string' ? value.toLowerCase() : null
  } catch {
    return null
  }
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
  const { topic, shop, triggeredAt } = hook

  const bodyShop = signedShop(topic, rawBody)
  if (bodyShop && bodyShop !== shop) {
    console.error(`[shopify-app] webhook ${topic} header shop does not match the signed body`)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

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
