import { describe, it, expect, vi, afterEach } from 'vitest'
import { organicEngagement } from './derive'

const row = (channel: string, activeUsers: string | number, keyEvents: string | number) => ({ sessionDefaultChannelGroup: channel, activeUsers, keyEvents })
const lead = (eventCount: string | number) => ({ sessionDefaultChannelGroup: 'Organic Search', eventName: 'form_submit', eventCount })

afterEach(() => vi.restoreAllMocks())

describe('organicEngagement', () => {
  it('reads users from the Organic Search row only', () => {
    const main = [row('Direct', 900, 90), row('Organic Search', 120, 12)]
    expect(organicEngagement(main, null, null).users).toBe(120)
  })

  it('reads key events from keyEvents when the client has no allowlist', () => {
    const main = [row('Direct', 900, 90), row('Organic Search', 120, 12)]
    expect(organicEngagement(main, null, null).keyEvents).toBe(12)
  })

  it('reads key events from the summed allowlist events when leads are given, ignoring keyEvents', () => {
    const main = [row('Organic Search', 120, 12)]
    const leads = { main: [lead(3), lead('4')], prior: null }
    expect(organicEngagement(main, null, leads).keyEvents).toBe(7)
  })

  it('shows a real zero when the query answered with no organic row', () => {
    expect(organicEngagement([row('Direct', 5, 1)], null, null)).toMatchObject({ users: 0, keyEvents: 0 })
  })

  it('works out the change against the prior period', () => {
    const out = organicEngagement(
      [row('Organic Search', 150, 20)], [row('Organic Search', 100, 10)], { main: [lead(20)], prior: [lead(40)] },
    )
    expect(out.usersDelta).toBe(50)
    expect(out.keyEvents).toBe(20)
    expect(out.keyEventsDelta).toBe(-50)
  })

  it('has no change when the prior is missing or zero', () => {
    const main = [row('Organic Search', 150, 20)]
    expect(organicEngagement(main, null, null)).toMatchObject({ usersDelta: null, keyEventsDelta: null })
    expect(organicEngagement(main, [row('Organic Search', 0, 0)], null)).toMatchObject({ usersDelta: null, keyEventsDelta: null })
    expect(organicEngagement(main, [row('Direct', 4, 4)], null)).toMatchObject({ usersDelta: null, keyEventsDelta: null })
  })

  it('is null, not zero, when a query failed or a number is malformed', () => {
    expect(organicEngagement(null, null, null)).toMatchObject({ users: null, keyEvents: null })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const bad = [row('Organic Search', 'abc', '')]
    expect(organicEngagement(bad, null, null)).toMatchObject({ users: null, keyEvents: null })
    expect(organicEngagement([row('Organic Search', 5, 1)], null, { main: [lead('x')], prior: null }).keyEvents).toBeNull()
  })

  it('has no key events when the allowlist is set but its query failed', () => {
    expect(organicEngagement([row('Organic Search', 5, 1)], null, { main: null, prior: null }).keyEvents).toBeNull()
  })
})
