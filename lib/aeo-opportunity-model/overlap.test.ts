import { describe, expect, it } from 'vitest'
import { collapseTerms } from './overlap'

// Terms recorded by the auto matching trial (docs/findings/2026-12-08-aeo-opportunity-auto-matching-trial.md, addendum).
describe('collapseTerms', () => {
  it('protein powder brands, protein powder types and unflavored protein powder collapse to protein powder', () => {
    const out = collapseTerms(['protein powder brands', 'protein powder types', 'unflavored protein powder', 'protein powder'], [])
    expect(out.get('protein powder brands')).toBe('protein powder')
    expect(out.get('protein powder types')).toBe('protein powder')
    expect(out.get('unflavored protein powder')).toBe('protein powder')
    expect(out.get('protein powder')).toBe('protein powder')
  })

  it('stim-free workout supplements collapses to workout supplements', () => {
    const out = collapseTerms(['stim-free workout supplements', 'workout supplements'], [])
    expect(out.get('stim-free workout supplements')).toBe('workout supplements')
    expect(out.get('workout supplements')).toBe('workout supplements')
  })

  it('a one-word term never absorbs', () => {
    const out = collapseTerms(['protein', 'protein powder'], [])
    expect(out.get('protein')).toBe('protein')
    expect(out.get('protein powder')).toBe('protein powder')
  })

  it('a fixed (checked) term is a target but is never rewritten', () => {
    const out = collapseTerms(['whey protein powder brands'], ['protein powder brands', 'protein powder'])
    expect(out.get('whey protein powder brands')).toBe('protein powder')
    // The fixed term contains another fixed term, yet it is not in the map and nothing rewrites it.
    expect(out.has('protein powder brands')).toBe(false)
  })

  it('a term with the same key as a fixed term takes the fixed text', () => {
    const out = collapseTerms(['protein powder'], ['Protein Powder'])
    expect(out.get('protein powder')).toBe('Protein Powder')
  })

  it('the shortest target wins, then alphabetical', () => {
    const fewest = collapseTerms(['best vegan protein powder for women', 'vegan protein powder', 'protein powder'], [])
    expect(fewest.get('best vegan protein powder for women')).toBe('protein powder')
    const tie = collapseTerms(['best vegan protein bars', 'vegan protein', 'protein bars'], [])
    expect(tie.get('best vegan protein bars')).toBe('protein bars')
  })

  it('matches whole words in order, not substrings', () => {
    const out = collapseTerms(['protein powders guide', 'protein powder', 'powder protein shake'], [])
    expect(out.get('protein powders guide')).toBe('protein powders guide')
    expect(out.get('powder protein shake')).toBe('powder protein shake')
  })

  it('two terms that differ only in inner spaces are one term', () => {
    const out = collapseTerms(['protein  powder', 'protein powder'], [])
    expect(out.get('protein  powder')).toBe('protein  powder')
    expect(out.get('protein powder')).toBe('protein  powder')
  })

  it('a tab variant is the same term, and absorbs like it', () => {
    const out = collapseTerms(['protein\tpowder', 'protein powder', 'protein powder\tbrands'], [])
    expect(out.get('protein\tpowder')).toBe('protein\tpowder')
    expect(out.get('protein powder')).toBe('protein\tpowder')
    expect(out.get('protein powder\tbrands')).toBe('protein\tpowder')
  })

  it('a chain ends at the shortest term', () => {
    const out = collapseTerms(['a b c d', 'b c d', 'b c'], [])
    expect(out.get('a b c d')).toBe('b c')
    expect(out.get('b c d')).toBe('b c')
    expect(out.get('b c')).toBe('b c')
  })

  it('a fixed term matches on the same whitespace form', () => {
    const out = collapseTerms(['protein powder', 'protein powder brands'], ['Protein  Powder'])
    expect(out.get('protein powder')).toBe('Protein  Powder')
    expect(out.get('protein powder brands')).toBe('Protein  Powder')
  })

  it('ends on whitespace variants from model output', () => {
    const out = collapseTerms(['protein  powder', 'protein powder', 'protein powder', 'protein\tpowder', 'whey  protein powder'], [])
    expect(new Set(out.values())).toEqual(new Set(['protein  powder']))
  }, 1_000)

  it('keys by trimmed lowercase and splits on any whitespace', () => {
    const out = collapseTerms(['  Protein   Powder Brands ', 'protein powder'], [])
    expect(out.get('protein   powder brands')).toBe('protein powder')
  })
})
