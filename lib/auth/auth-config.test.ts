// The real auth.ts: what it hands Auth.js, called the way Auth.js calls it. (Other tests get a stub of @/auth.)
import { beforeEach, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ config: null as unknown, row: null as null | { role: string; slug: string } }))
const ID = { email: 'viewer@acme.test', clientId: 'c1', sharedPasswordHash: 'hash' }
vi.unmock('@/auth')
vi.mock('next-auth', () => ({ default: (config: unknown) => { h.config = config; return {} } }))
vi.mock('@/lib/db/queries', () => ({ getClientByEmail: async () => h.row, getUserAuthRecord: async () => h.row && { ...ID, ...h.row } }))
vi.mock('@/lib/auth/password', () => ({ verifyPassword: async (plain: string) => plain === 'made-up' }))

type Config = {
  providers: { id: string; options?: { id?: string; authorize?: (c: object) => Promise<object | null> } }[]
  callbacks: { jwt: (args: object) => Promise<Record<string, unknown> | null> }
}
let config: Config
beforeEach(async () => {
  h.row = null
  await import('@/auth')
  config = h.config as Config
})

test('a team member signs in with Google and keeps the session on later requests', async () => {
  // An id in the options wins, as in Auth.js.
  const provider = config.providers.map((p) => p.options?.id ?? p.id).find((id) => id !== 'credentials')
  const user = { email: 'someone@avenuez.com' }
  const token = await config.callbacks.jwt({ token: { ...user }, user, account: { provider } })
  expect(token).toMatchObject({ role: 'INTERNAL_ANALYST', clientSlug: 'avenue-z' })
  expect(await config.callbacks.jwt({ token })).toMatchObject({ role: 'INTERNAL_ANALYST', clientSlug: 'avenue-z' })
  h.row = { role: 'INTERNAL_ADMIN', slug: 'avenue-z' }
  expect((await config.callbacks.jwt({ token }))?.role).toBe('INTERNAL_ADMIN')
})

test('a client user signs in with the password and keeps the session on later requests', async () => {
  h.row = { role: 'CLIENT_VIEWER', slug: 'acme' }
  const authorize = config.providers.find((p) => p.id === 'credentials')!.options!.authorize!
  expect(await authorize({ email: ID.email, password: 'wrong' })).toBeNull()
  const user = await authorize({ email: ID.email, password: 'made-up' })
  const token = await config.callbacks.jwt({ token: { email: ID.email }, user, account: { provider: 'credentials' } })
  expect(token).toMatchObject({ role: 'CLIENT_VIEWER', clientSlug: 'acme' })
  expect(await config.callbacks.jwt({ token })).toEqual(token)
  h.row = { role: 'CLIENT_ADMIN', slug: 'acme' }
  expect((await config.callbacks.jwt({ token }))?.role).toBe('CLIENT_ADMIN')
  h.row = { role: 'CLIENT_VIEWER', slug: 'other' }
  expect(await config.callbacks.jwt({ token })).toBeNull()
})
