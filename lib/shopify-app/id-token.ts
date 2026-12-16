import { jwtVerify } from 'jose'
import { isValidShop } from '@/lib/shopify/oauth'

// A Shopify ID token is a short JWT (well under 2 KB); anything larger is not one, so it is refused before parsing.
const MAX_TOKEN_LENGTH = 8192

/**
 * Checks the ID token Shopify gives an embedded app and returns the shop it names, or null for any token that fails.
 * The shop comes only from the verified claims: HS256 signature with the app's secret, audience is this app, not
 * expired or early (5 seconds of clock drift allowed), and iss and dest name the same myshopify.com shop.
 */
export async function shopFromIdToken(
  token: string,
  env: { clientId: string; secret: string },
  now: Date = new Date(),
): Promise<string | null> {
  if (!token || token.length > MAX_TOKEN_LENGTH) return null
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(env.secret), {
      algorithms: ['HS256'],
      audience: env.clientId,
      clockTolerance: 5,
      currentDate: now,
      requiredClaims: ['exp', 'iss', 'dest'],
    })
    const { iss, dest } = payload
    if (typeof iss !== 'string' || typeof dest !== 'string') return null
    if (!dest.startsWith('https://')) return null
    const shop = dest.slice('https://'.length)
    if (!isValidShop(shop) || iss !== `https://${shop}/admin`) return null
    return shop
  } catch {
    return null
  }
}
