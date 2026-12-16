import { describe, expect, test } from 'vitest'
import { render } from '@testing-library/react'
import { DataDelayedNotice, adsNoticeText } from './data-delayed-notice'

describe('adsNoticeText (C3)', () => {
  test('marts behind schedule: data delayed, showing through the newest day', () => {
    expect(adsNoticeText({ kind: 'clipped', from: null, through: '2026-11-16', empty: false, late: true }))
      .toBe('Data delayed — showing through Nov 16, 2026.')
  })
  test('on the Overview it names the channel', () => {
    expect(adsNoticeText({ kind: 'clipped', from: null, through: '2026-11-16', empty: false, late: true }, 'Paid Search'))
      .toBe('Paid Search data delayed — showing through Nov 16, 2026.')
  })
  test('a range starting before the history floor says where it now starts', () => {
    expect(adsNoticeText({ kind: 'clipped', from: '2026-04-01', through: null, empty: false, late: true }))
      .toBe('Paid Search history starts Apr 1, 2026, so this range is shown from then.')
  })
  test('Year to Date is clipped at both ends: both sentences', () => {
    expect(adsNoticeText({ kind: 'clipped', from: '2026-04-01', through: '2026-11-16', empty: false, late: true }))
      .toBe('Data delayed — showing through Nov 16, 2026. Paid Search history starts Apr 1, 2026, so this range is shown from then.')
  })
  test('nothing of the range is in yet', () => {
    expect(adsNoticeText({ kind: 'clipped', from: null, through: '2026-11-15', empty: true, late: true }))
      .toBe('Data delayed — showing through Nov 15, 2026, so this range has no data yet.')
  })
  test('a range entirely before the history floor', () => {
    expect(adsNoticeText({ kind: 'clipped', from: '2026-04-01', through: null, empty: true, late: true }))
      .toBe('Paid Search history starts Apr 1, 2026, so this range has no data.')
  })
  test('BigQuery failed', () => {
    expect(adsNoticeText({ kind: 'unavailable' })).toBe("Data delayed — Paid Search data can't be loaded right now. Try again shortly.")
  })
})

describe('adsNoticeText when nothing is late (#461 finding 3)', () => {
  const onTime = { kind: 'clipped', from: null, through: '2026-11-16', empty: false, late: false } as const
  test('a range reaching today, marts on schedule: showing through, not delayed', () => {
    expect(adsNoticeText(onTime)).toBe('Showing data through Nov 16, 2026, the latest day available.')
  })
  test('on the Overview it names the channel', () => {
    expect(adsNoticeText(onTime, 'Paid Search')).toBe('Paid Search: showing data through Nov 16, 2026, the latest day available.')
  })
  test('This Week on a Monday: nothing in yet, still not delayed', () => {
    expect(adsNoticeText({ ...onTime, through: '2026-11-15', empty: true }))
      .toBe('Showing data through Nov 15, 2026, the latest day available, so this range has no data yet.')
  })
  test('the history sentence is unchanged', () => {
    expect(adsNoticeText({ ...onTime, from: '2026-04-01' }))
      .toBe('Showing data through Nov 16, 2026, the latest day available. Paid Search history starts Apr 1, 2026, so this range is shown from then.')
  })
})

describe('adsNoticeText for Meta (C2)', () => {
  test('the failure sentence names the source', () => {
    expect(adsNoticeText({ kind: 'unavailable' }, undefined, 'Meta')).toBe("Data delayed — Meta data can't be loaded right now. Try again shortly.")
  })
  test('the history sentence names the source', () => {
    expect(adsNoticeText({ kind: 'clipped', from: '2024-01-01', through: null, empty: false, late: true }, undefined, 'Meta'))
      .toBe('Meta history starts Jan 1, 2024, so this range is shown from then.')
  })
  test('on the Overview the channel and the source are both Meta', () => {
    expect(adsNoticeText({ kind: 'clipped', from: '2024-01-01', through: '2026-11-16', empty: false, late: true }, 'Meta', 'Meta'))
      .toBe('Meta data delayed — showing through Nov 16, 2026. Meta history starts Jan 1, 2024, so this range is shown from then.')
  })
})

describe('adsNoticeText for reach (C4)', () => {
  test('a stale reach snapshot: the sums are shown, reach and frequency wait on the snapshot', () => {
    expect(adsNoticeText({ kind: 'reach', reason: 'delayed' }, undefined, 'Meta'))
      .toBe("Data delayed — Meta reach and frequency are waiting on today's snapshot, so they show — for now.")
  })
  test('a failed reach read', () => {
    expect(adsNoticeText({ kind: 'reach', reason: 'unavailable' }, undefined, 'LinkedIn'))
      .toBe("Data delayed — LinkedIn reach and frequency can't be loaded right now. Try again shortly.")
  })
})

describe('DataDelayedNotice', () => {
  test('renders nothing without a notice', () => {
    expect(render(<DataDelayedNotice notice={null} />).container.innerHTML).toBe('')
  })
  test('renders the text as a note that prints in the PDF', () => {
    const { getByRole } = render(<DataDelayedNotice notice={{ kind: 'clipped', from: null, through: '2026-11-16', empty: false, late: true }} />)
    const note = getByRole('note')
    expect(note.textContent).toBe('Data delayed — showing through Nov 16, 2026.')
    expect(note.hasAttribute('data-export-block')).toBe(true)
    expect(note.hasAttribute('data-export-hide')).toBe(false)
  })
  test('a notice with nothing late is muted, not a warning', () => {
    const late = render(<DataDelayedNotice notice={{ kind: 'clipped', from: null, through: '2026-11-16', empty: false, late: true }} />).getByRole('note')
    expect(late.className).toContain('text-brand-yellow')
    const onTime = render(<DataDelayedNotice notice={{ kind: 'clipped', from: null, through: '2026-11-16', empty: false, late: false }} />).getAllByRole('note')[1]
    expect(onTime.className).not.toContain('text-brand-yellow')
    expect(onTime.className).toContain('text-text-muted')
  })
  test('passes the source through to the text', () => {
    const { getByRole } = render(<DataDelayedNotice notice={{ kind: 'unavailable' }} source="Meta" />)
    expect(getByRole('note').textContent).toBe("Data delayed — Meta data can't be loaded right now. Try again shortly.")
  })
})
