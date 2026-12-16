import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { FreshnessNotices } from './freshness-notices'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-16T15:00:00Z'))
})
afterEach(() => { vi.useRealTimers() })

const note = (through: string) => {
  render(<FreshnessNotices freshness={[{ source: 'platform', through }]} start="2026-12-01" end="2026-12-16" />)
  return screen.getByRole('note')
}

test('a range reaching today ends on yesterday without being called delayed', () => {
  expect(note('2026-12-15')).toHaveTextContent('Platform: showing data through Dec 15, 2026, the latest day available.')
})

test('a source behind schedule is called delayed', () => {
  expect(note('2026-12-12')).toHaveTextContent('Platform data delayed — showing through Dec 12, 2026.')
})
