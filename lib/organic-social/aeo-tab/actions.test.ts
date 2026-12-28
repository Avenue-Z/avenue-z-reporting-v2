import { describe, expect, it } from 'vitest'
import { AEO_GAP_ACTION_PREFIX, isAeoGapActionViewKey } from './actions'
import { aeoGapActionViewKey } from './action-key'
import { isCommentaryViewKey, recommendationsViewKeyFor, type CommentaryViewKey } from '@/lib/commentary/views'

// Recommended actions on URL gaps (spec 2026-12-28-aeo-tab-concept-rebuild.md, section 5): rows of report_commentary, keyed by the gap's link.
const HEX = 'a'.repeat(32)
const key = (h: string) => `organic-social:aeo-informed:gap:${h}`

describe('which keys the commentary write path takes', () => {
  it('accepts the exact action key', () => {
    expect(AEO_GAP_ACTION_PREFIX).toBe('organic-social:aeo-informed:gap:')
    expect(isCommentaryViewKey(key(HEX))).toBe(true)
    expect(isAeoGapActionViewKey(key(HEX))).toBe(true)
  })
  it.each([HEX.slice(1), `${HEX}a`, HEX.toUpperCase(), `${HEX}:recommendations`, `${HEX}\n`, 'g'.repeat(32), ''])('refuses %j', (h) => expect(isCommentaryViewKey(key(h))).toBe(false))
  it('refuses the hash under another prefix', () => {
    for (const k of [`organic-social:gap:${HEX}`, ` ${key(HEX)}`, HEX]) expect(isCommentaryViewKey(k)).toBe(false)
  })
  it('an action has no Recommendations key', () => expect(recommendationsViewKeyFor(key(HEX) as CommentaryViewKey)).toBeNull())
})

describe('aeoGapActionViewKey', () => {
  it('is the same for the same link, differs with any part of it, and is a key the write path takes', () => {
    const a = aeoGapActionViewKey('https://www.youtube.com/watch?v=one')
    expect(aeoGapActionViewKey('https://www.youtube.com/watch?v=one')).toBe(a)
    expect(aeoGapActionViewKey('https://www.youtube.com/watch?v=two')).not.toBe(a)
    expect(isCommentaryViewKey(a)).toBe(true)
  })
  it('is the first 32 hex characters of the link\'s SHA-256, so a saved action is found again', () => {
    expect(aeoGapActionViewKey('https://example.com/a')).toBe(key('2dce0a4c50441bfccfa9caf4b58c3cba'))
  })
})
