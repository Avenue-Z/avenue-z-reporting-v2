import { keywordKey } from './keyword-key'

// The overlap rule for suggested terms (spec 6.2 step 4, measured in
// docs/findings/2026-12-08-aeo-opportunity-auto-matching-trial.md, addendum). Pure.

/** One form per term: `keywordKey` (trim, lowercase), then any run of whitespace as one space. */
const formOf = (term: string) => keywordKey(term).split(/\s+/).join(' ')
const wordsOf = (form: string) => form.split(' ')

/** True when `inner` appears inside `outer` as consecutive whole words. */
function containsRun(outer: string[], inner: string[]): boolean {
  for (let start = 0; start + inner.length <= outer.length; start++) {
    if (inner.every((word, i) => outer[start + i] === word)) return true
  }
  return false
}

/**
 * Maps `keywordKey(term)` of every term in `terms` to the term it is kept as. Terms whose words are the same (they differ
 * only in case or whitespace) are one term. A term is rewritten to the shortest other term in the set (fewest words, then
 * alphabetical) of at least two words that appears inside it as consecutive words, repeated until nothing changes. A
 * target always has fewer words than the term it rewrites, so every rewrite shrinks and the loop ends. `fixed` terms
 * (stored matches) are targets but are never rewritten, and a term with the same words as a fixed term takes the fixed
 * term's text. One-word terms never absorb others.
 */
export function collapseTerms(terms: string[], fixed: string[]): Map<string, string> {
  const text = new Map<string, string>()
  const fixedForms = new Set<string>()
  for (const term of fixed) {
    const form = formOf(term)
    if (!text.has(form)) text.set(form, term.trim())
    fixedForms.add(form)
  }
  // Each suggested form points at its current target form, which starts as itself.
  const target = new Map<string, string>()
  for (const term of terms) {
    const form = formOf(term)
    if (!text.has(form)) text.set(form, term.trim())
    target.set(form, form)
  }

  for (let changed = true; changed;) {
    changed = false
    const pool = [...new Set([...fixedForms, ...target.values()])]
      .map((form) => ({ form, words: wordsOf(form) }))
      .filter((t) => t.words.length >= 2)
    for (const [form, current] of target) {
      if (fixedForms.has(current)) continue
      const words = wordsOf(current)
      let best: { form: string; words: string[] } | null = null
      for (const candidate of pool) {
        if (candidate.words.length >= words.length || !containsRun(words, candidate.words)) continue
        if (!best || candidate.words.length < best.words.length || (candidate.words.length === best.words.length && candidate.form < best.form)) {
          best = candidate
        }
      }
      if (best) {
        target.set(form, best.form)
        changed = true
      }
    }
  }

  const out = new Map<string, string>()
  for (const term of terms) out.set(keywordKey(term), text.get(target.get(formOf(term))!)!)
  return out
}
