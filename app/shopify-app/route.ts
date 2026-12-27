/**
 * The shared Shopify app's screen, loaded in an iframe inside a store's admin at /shopify-app?shop=<store>.myshopify.com.
 * Not behind the login (lib/auth/api-routes.test.ts): it holds no data, and the one call it makes to the session route
 * carries Shopify's signed ID token. The page body is built in lib/shopify-app/screen.ts.
 */
import { plainPage, screenResponse } from '@/lib/shopify-app/screen'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  // The client id is public (it is in the page); the secret is never read here.
  const clientId = process.env.SHOPIFY_APP_CLIENT_ID
  const r = clientId
    ? screenResponse(new URL(req.url).searchParams.get('shop'), clientId)
    : plainPage(500, 'This app is not set up yet.')
  if (!clientId) console.error('[shopify-app] SHOPIFY_APP_CLIENT_ID is not set')
  return new Response(r.html, { status: r.status, headers: r.headers })
}
