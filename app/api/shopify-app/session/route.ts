/**
 * The shared Shopify app's embedded screen calls this with Shopify's signed ID token
 * (Authorization: Bearer <token>). The shop and the time recorded are the ones inside the verified token, never from the
 * body, query or a header. No Admin API call is made and no per-store token is kept. Not behind the login: the token is
 * the credential (see lib/auth/api-routes.test.ts).
 */
import { NextResponse } from 'next/server'
import { shopFromIdToken } from '@/lib/shopify-app/id-token'
import { recordOpen } from '@/lib/shopify-app/installs'

export const dynamic = 'force-dynamic'

function unauthorized() {
  // Tells App Bridge to fetch a fresh token and retry.
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: { 'X-Shopify-Retry-Invalid-Session-Request': '1' } })
}

export async function POST(req: Request) {
  const clientId = process.env.SHOPIFY_APP_CLIENT_ID
  const secret = process.env.SHOPIFY_APP_CLIENT_SECRET
  const missing = !clientId ? 'SHOPIFY_APP_CLIENT_ID' : !secret ? 'SHOPIFY_APP_CLIENT_SECRET' : null
  if (!clientId || !secret) {
    console.error(`[shopify-app] ${missing} is not set`)
    return NextResponse.json({ error: 'Not configured' }, { status: 500 })
  }

  const token = /^Bearer (\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  const open = token ? await shopFromIdToken(token, { clientId, secret }) : null
  if (!open) return unauthorized()

  try {
    return NextResponse.json(await recordOpen(open.shop, open.issuedAt))
  } catch {
    // The error is left out of the log: it can carry the query text. The shop is verified, so it is safe to name.
    console.error(`[shopify-app] could not record an open for ${open.shop}`)
    return NextResponse.json({ error: 'Could not record the open' }, { status: 500 })
  }
}
