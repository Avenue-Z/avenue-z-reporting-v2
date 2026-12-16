// @vitest-environment node
import { SignJWT, UnsecuredJWT } from 'jose'
import { describe, expect, test } from 'vitest'
import { shopFromIdToken } from './id-token'

const SECRET = 'made-up-client-secret-for-tests'
const CLIENT_ID = 'made-up-client-id'
const ENV = { clientId: CLIENT_ID, secret: SECRET }
const SHOP = 'test-store.myshopify.com'
const NOW = new Date('2026-12-20T12:00:00Z')
const sec = (d: Date) => Math.floor(d.getTime() / 1000)

type Claims = { iss?: string; dest?: string; aud?: string; exp?: number; nbf?: number }
function sign(over: Claims = {}, secret = SECRET) {
  const c = { iss: `https://${SHOP}/admin`, dest: `https://${SHOP}`, aud: CLIENT_ID, exp: sec(NOW) + 60, nbf: sec(NOW) - 5, ...over }
  return new SignJWT({ dest: c.dest, sub: '1' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(c.iss).setAudience(c.aud).setExpirationTime(c.exp).setNotBefore(c.nbf)
    .sign(new TextEncoder().encode(secret))
}

test('a valid token returns its shop', async () => {
  expect(await shopFromIdToken(await sign(), ENV, NOW)).toBe(SHOP)
})

describe('a token that must not be trusted', () => {
  const cases: [string, () => Promise<string>][] = [
    ['signed with another secret', () => sign({}, 'another-secret-entirely')],
    ['expired', () => sign({ exp: sec(NOW) - 60 })],
    ['not yet valid', () => sign({ nbf: sec(NOW) + 60 })],
    ['aud is another app', () => sign({ aud: 'another-app' })],
    ['alg none', async () => new UnsecuredJWT({ dest: `https://${SHOP}` })
      .setIssuer(`https://${SHOP}/admin`).setAudience(CLIENT_ID).setExpirationTime(sec(NOW) + 60).encode()],
    ['iss and dest name different shops', () => sign({ iss: 'https://other-store.myshopify.com/admin' })],
    ['dest is not a myshopify.com host', () => sign({ iss: 'https://evil.example.com/admin', dest: 'https://evil.example.com' })],
    ['dest has a path', () => sign({ dest: `https://${SHOP}/x` })],
    ['not a token', async () => 'not.a.jwt'],
    ['empty', async () => ''],
    ['oversized', async () => 'a'.repeat(20_000)],
  ]
  test.each(cases)('%s → null', async (_name, make) => {
    expect(await shopFromIdToken(await make(), ENV, NOW)).toBeNull()
  })

  test('a token with no expiry → null', async () => {
    const t = await new SignJWT({ dest: `https://${SHOP}` }).setProtectedHeader({ alg: 'HS256' })
      .setIssuer(`https://${SHOP}/admin`).setAudience(CLIENT_ID).sign(new TextEncoder().encode(SECRET))
    expect(await shopFromIdToken(t, ENV, NOW)).toBeNull()
  })
})

test('5 seconds of clock drift is tolerated', async () => {
  expect(await shopFromIdToken(await sign({ nbf: sec(NOW) + 4 }), ENV, NOW)).toBe(SHOP)
})
