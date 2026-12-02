import { describe, expect, it } from 'vitest'
import { buildDrafts } from './drafts'

const input = {
  themes: { positive: ['Kind and patient advisors', 'Help <b>finding</b> care'], neutral: [], negative: ['Cost of care'] },
  examples: { positive: ['Thank you, you helped us <a href="https://x.test">here</a>'], neutral: ['Do you cover Ohio?'], negative: ['<script>alert(1)</script> too expensive'] },
  takeaways: { insights: ['Negative held steady.', 'Neutral rose.'], strategy: ['Answer cost questions plainly & early.'] },
}

describe('buildDrafts (spec 8.2)', () => {
  const drafts = new Map(buildDrafts(input).map((d) => [d.boxId, d.bodyHtml]))

  it('drafts the seven model boxes, never p-data', () => {
    expect([...drafts.keys()]).toEqual(['p-themes-pos', 'p-themes-neu', 'p-themes-neg', 'p-examples-pos', 'p-examples-neu', 'p-examples-neg', 'p-takeaways'])
  })

  it('themes are a numbered list, escaped', () => {
    expect(drafts.get('p-themes-pos')).toBe('<ol><li>Kind and patient advisors</li><li>Help &lt;b&gt;finding&lt;/b&gt; care</li></ol>')
  })

  it('an empty sentiment says so plainly', () => {
    expect(drafts.get('p-themes-neu')).toBe('<p>No themes this month.</p>')
  })

  it('a link or a script in a comment is plain text, inside the deck\'s quote marks', () => {
    const pos = drafts.get('p-examples-pos')!
    expect(pos).not.toMatch(/<a\b/)
    expect(pos).toContain('&lt;a href=')
    expect(drafts.get('p-examples-neg')).not.toMatch(/<script/)
    expect(pos.startsWith('<ul><li>\u201c')).toBe(true)
  })

  it('takeaways follow the deck: Insights, then How This Should Inform Strategy', () => {
    expect(drafts.get('p-takeaways')).toBe('<h3>Insights</h3><ul><li>Negative held steady.</li><li>Neutral rose.</li></ul>'
      + '<h3>How This Should Inform Strategy</h3><ul><li>Answer cost questions plainly &amp; early.</li></ul>')
  })
})
