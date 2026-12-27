import { jwtVerify } from 'jose'
import { isValidShop } from '@/lib/shopify/oauth'

// A Shopify ID token is a short JWT (well under 2 KB); anything larger is not one, so it is refused before parsing.
const MAX_TOKEN_LENGTH = 8192
// Shopify's own library allows 10 seconds (JWT_PERMITTED_CLOCK_TOLERANCE in @shopify/shopify-api).
const CLOCK_TOLERANCE_S = 10

/**
 * Checks the ID token Shopify gives an embedded app and returns the shop it names and when Shopify issued it (iat), or
 * null for any token that fails.
 * The shop comes only from the verified claims: HS256 signature with the app's secret, audience is this app, not
 * expired or early (10 seconds of clock drift allowed), and iss and dest name the same myshopify.com shop.
 * iat orders an open against an uninstall (installs.ts), so it is required and may not be ahead of our clock.
 */
export async function shopFromIdToken(
  token: string,
  env: { clientId: string; secret: string },
  now: Date = new Date(),
): Promise<{ shop: string; issuedAt: Date } | null> {
  if (!token || token.length > MAX_TOKEN_LENGTH) return null
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(env.secret), {
      algorithms: ['HS256'],
      audience: env.clientId,
      clockTolerance: CLOCK_TOLERANCE_S,
      currentDate: now,
      requiredClaims: ['exp', 'iat', 'iss', 'dest'],
    })
    const { iss, dest, iat } = payload
    if (typeof iss !== 'string' || typeof dest !== 'string' || typeof iat !== 'number') return null
    if (iat * 1000 > now.getTime() + CLOCK_TOLERANCE_S * 1000) return null
    if (!dest.startsWith('https://')) return null
    const shop = dest.slice('https://'.length)
    if (!isValidShop(shop) || iss !== `https://${shop}/admin`) return null
    return { shop, issuedAt: new Date(iat * 1000) }
  } catch {
    return null
  }
}
