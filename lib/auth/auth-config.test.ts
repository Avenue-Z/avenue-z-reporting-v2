// The real auth.ts: what it hands Auth.js, called the way Auth.js calls it. (Other tests get a stub of @/auth.)
import { beforeEach, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ config: null as unknown, row: null as null | { role: string; slug: string } }))
vi.unmock('@/auth')
vi.mock('next-auth', () => ({ default: (config: unknown) => { h.config = config; return {} } }))
vi.mock('@/lib/db/queries', () => ({ getClientByEmail: async () => h.row, getUserAuthRecord: async () => null }))

type Config = {
  providers: { id: string; options?: { id?: string } }[]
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
  const user = { email: 'viewer@acme.test' }
  const token = await config.callbacks.jwt({ token: { ...user }, user, account: { provider: 'credentials' } })
  expect(token).toMatchObject({ role: 'CLIENT_VIEWER', clientSlug: 'acme' })
  expect(await config.callbacks.jwt({ token })).toEqual(token)
})
