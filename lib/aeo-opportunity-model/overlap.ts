import { keywordKey } from './keyword-key'

// The overlap rule for suggested terms (spec 6.2 step 4; measured in
// docs/findings/2026-12-08-aeo-opportunity-auto-matching-trial.md, addendum). Pure.

const wordsOf = (key: string) => key.split(/\s+/)

/** True when `inner` appears inside `outer` as consecutive whole words. */
function containsRun(outer: string[], inner: string[]): boolean {
  for (let start = 0; start + inner.length <= outer.length; start++) {
    if (inner.every((word, i) => outer[start + i] === word)) return true
  }
  return false
}

/**
 * Maps `keywordKey(term)` of every term in `terms` to the term it is kept as. A term is rewritten to the shortest other
 * term in the set (fewest words, then alphabetical by key) of at least two words that appears inside it as consecutive
 * words, repeated until nothing changes. `fixed` terms (stored matches) are targets but are never rewritten, and a term
 * with the same key as a fixed term takes the fixed term's text. One-word terms never absorb others.
 */
export function collapseTerms(terms: string[], fixed: string[]): Map<string, string> {
  const text = new Map<string, string>()
  const fixedKeys = new Set<string>()
  for (const term of fixed) {
    const key = keywordKey(term)
    if (!text.has(key)) text.set(key, term.trim())
    fixedKeys.add(key)
  }
  // Each suggested key points at its current target key; it starts at itself.
  const target = new Map<string, string>()
  for (const term of terms) {
    const key = keywordKey(term)
    if (!text.has(key)) text.set(key, term.trim())
    target.set(key, key)
  }

  for (let changed = true; changed;) {
    changed = false
    const pool = [...new Set([...fixedKeys, ...target.values()])]
      .map((key) => ({ key, words: wordsOf(key) }))
      .filter((t) => t.words.length >= 2)
    for (const [key, current] of target) {
      if (fixedKeys.has(current)) continue
      const words = wordsOf(current)
      let best: { key: string; words: string[] } | null = null
      for (const candidate of pool) {
        if (candidate.key === current || !containsRun(words, candidate.words)) continue
        if (!best || candidate.words.length < best.words.length || (candidate.words.length === best.words.length && candidate.key < best.key)) {
          best = candidate
        }
      }
      if (best) {
        target.set(key, best.key)
        changed = true
      }
    }
  }

  const out = new Map<string, string>()
  for (const [key, kept] of target) out.set(key, text.get(kept)!)
  return out
}
