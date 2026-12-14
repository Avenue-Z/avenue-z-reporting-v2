import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { outboundAccess } from '@/lib/aeo-outbound/access'
import { opportunityAccess } from './access'

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })
const who = (email: string | null, role = 'INTERNAL_ANALYST') => ({ role, email })
const row = (over: Record<string, unknown> = {}) => ({ id: true, users: ['ana@avenuez.com'], admins: ['boss@avenuez.com'], sectionTitles: ['Strengths', 'Gaps'], fixedNextStep: null, rankAmong: null, peecOpportunityRows: 1, methodologyStatesPromptsAndModels: true, sidebarWordmark: 'AIVx', series: 'AI Visibility Snapshot', updatedAt: new Date('2026-10-10T09:00:00.000Z'), updatedBy: 'boss@avenuez.com', ...over })
const ENV = 'ryan@avenuez.com'
const read = async () => row()

test('any staff member with an Avenue Z email gets in with no list, and is not an admin', async () => {
  expect(await opportunityAccess(who('Newcomer@AvenueZ.com'), ENV, read)).toEqual({ ok: true, email: 'newcomer@avenuez.com', admin: false })
  expect(await opportunityAccess(who('newcomer@avenuez.com', 'INTERNAL_ADMIN'), ENV, read)).toEqual({ ok: true, email: 'newcomer@avenuez.com', admin: false })
  // Unset env and an empty settings row: still open to staff.
  expect(await opportunityAccess(who('newcomer@avenuez.com'), undefined, async () => null)).toEqual({ ok: true, email: 'newcomer@avenuez.com', admin: false })
})

test('admin still comes from the env list and the Settings admins list, never the users list', async () => {
  expect(await opportunityAccess(who('ryan@avenuez.com'), ENV, read)).toEqual({ ok: true, email: 'ryan@avenuez.com', admin: true })
  expect(await opportunityAccess(who('boss@avenuez.com'), ENV, read)).toEqual({ ok: true, email: 'boss@avenuez.com', admin: true })
  expect(await opportunityAccess(who('ana@avenuez.com'), ENV, read)).toEqual({ ok: true, email: 'ana@avenuez.com', admin: false })
})

test('a client role is refused and never reaches the settings', async () => {
  const spy = vi.fn(read)
  for (const role of ['CLIENT_ADMIN', 'CLIENT_VIEWER', '', 'SOMETHING_ELSE']) {
    expect(await opportunityAccess(who('ana@avenuez.com', role), ENV, spy)).toEqual({ ok: false, reason: 'forbidden' })
  }
  expect(await opportunityAccess(null, ENV, spy)).toEqual({ ok: false, reason: 'forbidden' })
  expect(await opportunityAccess(undefined, ENV, spy)).toEqual({ ok: false, reason: 'forbidden' })
  expect(spy).not.toHaveBeenCalled()
})

test('a staff role without an Avenue Z email is refused, even when a list names it', async () => {
  const spy = vi.fn(read)
  expect(await opportunityAccess(who('ryan@gmail.com'), 'ryan@gmail.com', spy)).toEqual({ ok: false, reason: 'forbidden' })
  expect(await opportunityAccess(who('ryan@avenuez.com.evil.test'), ENV, spy)).toEqual({ ok: false, reason: 'forbidden' })
  expect(await opportunityAccess(who(null), ENV, spy)).toEqual({ ok: false, reason: 'forbidden' })
  expect(await opportunityAccess(who('   '), ENV, spy)).toEqual({ ok: false, reason: 'forbidden' })
  expect(spy).not.toHaveBeenCalled()
})

test('settings that cannot be read lock nobody out: staff get in, admin falls back to the env list alone', async () => {
  const fail = async () => { throw new Error('db down') }
  expect(await opportunityAccess(who('newcomer@avenuez.com'), ENV, fail)).toEqual({ ok: true, email: 'newcomer@avenuez.com', admin: false })
  expect(await opportunityAccess(who('boss@avenuez.com'), ENV, fail)).toEqual({ ok: true, email: 'boss@avenuez.com', admin: false })
  expect(await opportunityAccess(who('ryan@avenuez.com'), ENV, fail)).toEqual({ ok: true, email: 'ryan@avenuez.com', admin: true })
  // One fixed log line, never the error's own text.
  expect(console.error).toHaveBeenCalledWith('[aeo-opportunity-model] settings read failed reason=Error')
})

test('a settings row that breaks its contract grants no Settings admin', async () => {
  const bad = async () => row({ admins: ['boss@gmail.com'] })
  expect(await opportunityAccess(who('boss@avenuez.com'), ENV, bad)).toEqual({ ok: true, email: 'boss@avenuez.com', admin: false })
})

test('the AEO Outbound Snapshot keeps its list: the same unlisted staff member is refused there', async () => {
  const user = who('newcomer@avenuez.com')
  expect(await opportunityAccess(user, ENV, read)).toMatchObject({ ok: true })
  expect(await outboundAccess(user, ENV, read)).toEqual({ ok: false, admins: ['boss@avenuez.com', 'ryan@avenuez.com'], reason: 'forbidden' })
  // And with the settings unreadable it still says unavailable there, not open.
  expect(await outboundAccess(user, ENV, async () => { throw new Error('x') })).toEqual({ ok: false, admins: ['ryan@avenuez.com'], reason: 'unavailable' })
})
