// lib/organic-social/aeo-tab/actions.ts
// The commentary key of a recommended action on one URL gap (spec 2026-12-28-aeo-tab-concept-rebuild.md, section 5): the prefix plus a hash
// of the gap's link (action-key.ts, server only). Pure, because lib/commentary/views.ts reaches the browser. The links are the client's data
// and change every month, so these keys cannot be a fixed list like every other box's; the pattern is what the write path checks instead.
export const AEO_GAP_ACTION_PREFIX = 'organic-social:aeo-informed:gap:' as const
export type AeoGapActionViewKey = `${typeof AEO_GAP_ACTION_PREFIX}${string}`

const HASH = /^[0-9a-f]{32}$/

/** Exactly the prefix and 32 lowercase hex characters: nothing before, between or after. */
export function isAeoGapActionViewKey(v: string): v is AeoGapActionViewKey {
  // $ also matches before a final line break, so the length is checked too.
  return v.startsWith(AEO_GAP_ACTION_PREFIX) && v.length === AEO_GAP_ACTION_PREFIX.length + 32 && HASH.test(v.slice(AEO_GAP_ACTION_PREFIX.length))
}
