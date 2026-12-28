// @vitest-environment node
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { adder, clientLogin, owner, testSetup, viewer } from './setup-fixtures'

const t = testSetup()
vi.mock('@/lib/db/client', () => ({ db: t.db }))
let access: typeof import('./access'), people: typeof import('./people-store')
beforeAll(async () => { await t.setup(); access = await import('./access'); people = await import('./people-store') }, 30_000)
beforeEach(async () => {
  await t.reset()
  vi.stubEnv('CREATIVE_FUNNEL_OWNERS', ' Owner@avenuez.com, someone@example.com ,')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })
afterAll(async () => { await t.pg.close() })

test('only staff get as far as the database', async () => {
  for (const user of [null, undefined, clientLogin.user, { role: null, email: owner.user.email }]) {
    expect(await access.setupAccess(user)).toEqual({ ok: false, reason: 'forbidden', ask: [] })
  }
  expect(t.queries).toEqual([])
})
test('owners, adders and viewers', async () => {
  expect(await access.setupAccess({ ...owner.user, email: ' OWNER@avenuez.com ' })).toEqual({ ok: true, role: 'owner', email: 'owner@avenuez.com' })
  expect(await access.setupAccess(adder.user)).toEqual({ ok: true, role: 'adder', email: 'adder@avenuez.com' })
  expect(await access.setupAccess(viewer.user)).toEqual({ ok: false, reason: 'forbidden', ask: ['owner@avenuez.com', 'adder@avenuez.com'] })
  expect(await access.setupAccess({ role: viewer.user.role, email: null })).toMatchObject({ ok: false })
})
test('nobody outside avenuez.com gets in, whichever list they are on', async () => {
  await t.pg.exec(`update creative_funnel_people set adders = '["other@example.com"]'`)
  for (const email of ['someone@example.com', 'other@example.com']) expect(await access.setupAccess({ role: viewer.user.role, email })).toMatchObject({ ok: false })
})
test('a list that cannot be read keeps owners in and tells everyone else to try again', async () => {
  for (const broken of [`update creative_funnel_people set adders = '{"a": 1}'`, 'alter table creative_funnel_people rename to gone']) {
    await t.pg.exec(broken)
    expect(await access.setupAccess(owner.user)).toMatchObject({ ok: true, role: 'owner' })
    expect(await access.setupAccess(adder.user)).toEqual({ ok: false, reason: 'unavailable', ask: ['owner@avenuez.com'] })
  }
  await t.pg.exec('alter table gone rename to creative_funnel_people')
})
test('only owners remove and reopen', () => {
  expect(access.mayAsk('adder', 'remove') || access.mayAsk('adder', 'reopen')).toBe(false)
  expect(access.mayAsk('adder', 'publish') && access.mayAsk('owner', 'remove')).toBe(true)
})

test('the list saves with its log, and the second of two saves loses', async () => {
  await t.pg.exec('truncate creative_funnel_people')
  expect(await people.readPeople()).toEqual({ adders: [], updatedAt: null })
  const first = new Date('2026-12-27T10:00:00.123Z'), second = new Date('2026-12-27T11:00:00Z')
  expect(await people.savePeople(['a@avenuez.com'], [], 'owner@avenuez.com', first, null)).toBe(true)
  expect(await people.savePeople(['b@avenuez.com'], [], 'owner@avenuez.com', first, null)).toBe(false)
  expect(await people.savePeople(['b@avenuez.com'], ['a@avenuez.com'], 'owner@avenuez.com', second, first.toISOString())).toBe(true)
  expect(await people.savePeople(['c@avenuez.com'], ['a@avenuez.com'], 'owner@avenuez.com', second, first.toISOString())).toBe(false)
  expect(await people.readPeople()).toEqual({ adders: ['b@avenuez.com'], updatedAt: second.toISOString() })
  expect(await people.recentPeopleChanges()).toEqual([
    { at: second.toISOString(), by: 'owner@avenuez.com', added: ['b@avenuez.com'], removed: ['a@avenuez.com'] },
    { at: first.toISOString(), by: 'owner@avenuez.com', added: ['a@avenuez.com'], removed: [] },
  ])
})
