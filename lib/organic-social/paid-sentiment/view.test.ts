import { describe, expect, it } from 'vitest'
import { PAID_TILE_TITLES, coverageLine, paidPreviewLine, coverageWarning, olderDraftNotes, paidBoxAllowed, paidClientBoxShown, paidColumns, paidPillShown, pickPill, visiblePaidEntries } from './view'

describe('paidPillShown (spec 5, D12)', () => {
  it('staff see it whenever paidSheet is set; a client only with an approved run', () => {
    expect(paidPillShown({ paidOn: true, clientView: false, approvedRunId: null })).toBe(true)
    expect(paidPillShown({ paidOn: true, clientView: true, approvedRunId: null })).toBe(false)
    expect(paidPillShown({ paidOn: true, clientView: true, approvedRunId: 'r1' })).toBe(true)
    expect(paidPillShown({ paidOn: false, clientView: false, approvedRunId: 'r1' })).toBe(false)
  })
})

describe('pickPill', () => {
  it('opens Paid when asked and shown, and falls back to Brand when not', () => {
    expect(pickPill({ requested: 'paid', paidShown: true, brandShown: true, industryShown: true })).toBe('paid')
    expect(pickPill({ requested: 'paid', paidShown: false, brandShown: true, industryShown: true })).toBe('brand')
    expect(pickPill({ requested: 'industry', paidShown: true, brandShown: true, industryShown: true })).toBe('industry')
    expect(pickPill({ requested: 'industry', paidShown: true, brandShown: true, industryShown: false })).toBe('brand')
  })
  it('a client with no brand upload but an approved paid run lands on Paid (D12)', () => {
    expect(pickPill({ requested: 'brand', paidShown: true, brandShown: false, industryShown: false })).toBe('paid')
  })
})

describe('visiblePaidEntries (spec 8.2, D13)', () => {
  const e = (id: string) => ({ id, viewKey: 'k' }) as never
  it('drops entries drafted by another run, keeps the approved run\'s and a person\'s', () => {
    const links = new Map([['a', 'run-old'], ['b', 'run-approved']])
    expect(visiblePaidEntries([e('a'), e('b'), e('c')], links, 'run-approved').map((x: { id: string }) => x.id)).toEqual(['b', 'c'])
  })
  it('with no approved run, every drafted entry is dropped', () => {
    expect(visiblePaidEntries([e('a'), e('c')], new Map([['a', 'r']]), null).map((x: { id: string }) => x.id)).toEqual(['c'])
  })
})

describe('paidClientBoxShown (found on the dev check, 2026-12-02)', () => {
  it('staff always get the box', () => {
    expect(paidClientBoxShown({ clientView: false, previewing: false, clientEntry: false, upcoming: false })).toBe(true)
  })
  it('a client, a preview and the PDF get it when a client would open on an approved entry', () => {
    expect(paidClientBoxShown({ clientView: true, previewing: false, clientEntry: true, upcoming: false })).toBe(true)
    expect(paidClientBoxShown({ clientView: true, previewing: false, clientEntry: false, upcoming: false })).toBe(false)
  })
  it('only staff\'s preview also gets a month clients cannot open yet, as the Brand boxes do', () => {
    expect(paidClientBoxShown({ clientView: true, previewing: true, clientEntry: false, upcoming: true })).toBe(true)
    expect(paidClientBoxShown({ clientView: true, previewing: false, clientEntry: false, upcoming: true })).toBe(false)
    expect(paidClientBoxShown({ clientView: true, previewing: true, clientEntry: false, upcoming: false })).toBe(false)
  })
})

describe('the review fixes (majors 1 to 3)', () => {
  it('fails closed: without the run links a client gets only the person\'s p-data box', () => {
    expect(paidBoxAllowed({ clientView: true, linksRead: false, id: 'p-themes-pos' })).toBe(false)
    expect(paidBoxAllowed({ clientView: true, linksRead: false, id: 'p-data' })).toBe(true)
    expect(paidBoxAllowed({ clientView: true, linksRead: true, id: 'p-themes-pos' })).toBe(true)
    expect(paidBoxAllowed({ clientView: false, linksRead: false, id: 'p-themes-pos' })).toBe(true)
  })

  it('marks, for staff, every entry another run drafted', () => {
    const links = new Map([['a', 'run-old'], ['b', 'run-shown']])
    expect(olderDraftNotes([{ id: 'a' }, { id: 'b' }, { id: 'c' }], links, 'run-shown')).toEqual({ a: 'From an older draft: another run wrote this.' })
  })

  it('a client sees a column only with its box, staff always', () => {
    const all = ['pos', 'neu', 'neg'] as const
    expect(paidColumns(all, true, { pos: true, neu: false, neg: false })).toEqual(['pos'])
    expect(paidColumns(all, true, { pos: false, neu: false, neg: false })).toEqual([])
    expect(paidColumns(all, false, { pos: false, neu: false, neg: false })).toEqual(['pos', 'neu', 'neg'])
  })
})

describe('coverageLine and the tile titles (spec D23, D26)', () => {
  const NY = 'America/New_York'
  it('an engagement sheet: "Comments in the sheet", its first and last day, and the warning when it stops early', () => {
    expect(coverageLine({ layout: 'engagement', month: '2026-11', count: 1234, firstAt: '2026-11-01T15:00:00Z', lastAt: '2026-11-30T15:00:00Z', tabs: ['2026-11'], timeZone: NY }))
      .toEqual({ line: 'Comments in the sheet for November 2026: 1,234, November 1 to November 30.', warn: null })
    expect(coverageLine({ layout: 'engagement', month: '2026-11', count: 9, firstAt: '2026-11-01T15:00:00Z', lastAt: '2026-11-17T15:00:00Z', tabs: ['2026-11'], timeZone: NY }).warn)
      .toBe('The sheet has comments only up to November 17. Check the sheet is complete before generating.')
  })
  it('a monthly-list sheet: the count and the tab read, no days and never a warning', () => {
    expect(coverageLine({ layout: 'monthly-list', month: '2026-11', count: 2164, firstAt: '2026-11-01T12:00:00Z', lastAt: '2026-11-30T12:00:00Z', tabs: ['November'], timeZone: NY }))
      .toEqual({ line: 'Comments in the sheet for November 2026: 2,164 (tab "November").', warn: null })
  })
  it('the tiles say Comments, not Ad comments', () => {
    expect(PAID_TILE_TITLES).toEqual({ comments: 'Comments', positive: 'Positive sentiment', neutral: 'Neutral sentiment', negative: 'Negative sentiment' })
  })
})

describe('paidPreviewLine (spec D27): staff preview only, never a client or the PDF', () => {
  it('staff preview of a month that opens later: one line naming the month and its day', () => {
    expect(paidPreviewLine({ previewing: true, month: '2026-11', openDay: '2026-12-14' })).toBe('Client preview: clients see November 2026 from Dec 14.')
  })
  it('no line when not previewing (a real client, a client who adds the preview flag, the PDF: section.tsx gives none of them previewing)', () => {
    expect(paidPreviewLine({ previewing: false, month: '2026-11', openDay: '2026-12-14' })).toBeNull()
  })
  it('no line for a month already open', () => {
    expect(paidPreviewLine({ previewing: true, month: '2026-10', openDay: null })).toBeNull()
  })
})

describe('coverageWarning (spec 4, E2)', () => {
  it('warns when the last comment is more than 2 days before the month ends, in the zone', () => {
    expect(coverageWarning('2026-11-17T13:02:12Z', '2026-11', 'America/New_York'))
      .toBe('The sheet has comments only up to November 17. Check the sheet is complete before generating.')
    expect(coverageWarning('2026-11-29T15:00:00Z', '2026-11', 'America/New_York')).toBeNull()
    expect(coverageWarning(null, '2026-11', 'America/New_York')).toBeNull()
  })
})
