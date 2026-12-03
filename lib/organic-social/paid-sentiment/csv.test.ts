// The staff labels CSV (spec 8.3; D23 for a monthly-list run). Made-up comments only.
import { describe, expect, it } from 'vitest'
import { CSV_HEADER, labelsCsv } from './csv'
import type { RunComment } from './store'

const row = (interactionId: string, commentAt: string, text: string): RunComment =>
  ({ cid: 1, interactionId, commentAt, text, textHash: 'h', cut: false, sentiment: 'positive', ambiguous: false, theme: 'help' })

describe('labelsCsv', () => {
  it('an engagement comment keeps its time; a monthly-list comment has no time (its sheet has none)', () => {
    const csv = labelsCsv([row('i1', '2026-11-05T12:00:00Z', 'Great help'), row('list-abc-1', '2026-11-01T12:00:00Z', 'Too costly')])
    const lines = csv.trim().split('\r\n')
    expect(lines[0]).toBe(CSV_HEADER.join(','))
    expect(lines[1]).toBe('i1,2026-11-05T12:00:00Z,Great help,positive,false,help')
    expect(lines[2]).toBe('list-abc-1,,Too costly,positive,false,help')
  })

  it('a cell that starts like a formula gets an apostrophe', () => {
    expect(labelsCsv([row('i1', '2026-11-05T12:00:00Z', '=SUM(A1)')]).split('\r\n')[1]).toBe("i1,2026-11-05T12:00:00Z,'=SUM(A1),positive,false,help")
  })
})
