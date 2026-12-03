// Rows in one card (spec 2026-12-02-paid-ads-sentiment-design.md, D24). Made-up text only.
import { describe, expect, it } from 'vitest'
import { buildDrafts } from './drafts'
import { parseRows, rowFromEditor, rowsKindOf, rowsToHtml, unquote } from './rows'

const drafted = new Map(buildDrafts({
  themes: { positive: ['Kind advisors', 'Fast <help>'], neutral: [], negative: ['Cost'] },
  examples: { positive: ['Thank you so much', 'It\'s great'], neutral: [], negative: ['Too pricey'] },
  takeaways: { insights: ['Negative held.', 'Neutral rose.'], strategy: ['Answer cost & fees early.'] },
}).map((d) => [d.boxId, d.bodyHtml]))

describe('rowsKindOf', () => {
  it('names the three listed Paid cards and nothing else', () => {
    expect(rowsKindOf('organic-social:social-listening:p-themes-pos')).toBe('themes')
    expect(rowsKindOf('organic-social:social-listening:p-examples-neg')).toBe('examples')
    expect(rowsKindOf('organic-social:social-listening:p-takeaways')).toBe('takeaways')
    expect(rowsKindOf('organic-social:social-listening:p-data')).toBeNull()
    expect(rowsKindOf('organic-social:social-listening:b-kpis')).toBeNull()
  })
})

describe('parseRows', () => {
  it('a numbered list is one row per item, formatting kept', () => {
    expect(parseRows('<ol><li>One <strong>bold</strong></li><li><em>Two</em></li></ol>', 'themes'))
      .toEqual({ lists: [{ heading: null, rows: ['One <strong>bold</strong>', '<em>Two</em>'] }], placeholder: null })
  })

  it('an item the editor wrapped in a paragraph is the paragraph\'s text', () => {
    expect(parseRows('<ol><li><p>A <strong>b</strong></p></li></ol>', 'themes').lists[0].rows).toEqual(['A <strong>b</strong>'])
  })

  it('comment examples show without their curly quotes', () => {
    expect(parseRows(drafted.get('p-examples-pos')!, 'examples').lists[0].rows).toEqual(['Thank you so much', 'It\'s great'])
  })

  it('takeaways are two lists under their headings', () => {
    expect(parseRows(drafted.get('p-takeaways')!, 'takeaways').lists).toEqual([
      { heading: 'Insights', rows: ['Negative held.', 'Neutral rose.'] },
      { heading: 'How This Should Inform Strategy', rows: ['Answer cost &amp; fees early.'] },
    ])
  })

  it('a box rewritten as paragraphs shows each paragraph as a row, in order', () => {
    expect(parseRows('<p>First</p><p>Second <em>x</em></p>', 'themes').lists).toEqual([{ heading: null, rows: ['First', 'Second <em>x</em>'] }])
  })

  it('a placeholder box is the placeholder and one empty list to add to', () => {
    expect(parseRows('<p>No themes this month.</p>', 'themes')).toEqual({ lists: [{ heading: null, rows: [] }], placeholder: 'No themes this month.' })
    expect(parseRows('<p>No examples this month.</p>', 'examples').placeholder).toBe('No examples this month.')
  })

  it('a list left open (never stored so: the server balances tags) still keeps its items', () => {
    expect(parseRows('<ol><li>A</li><li>B</li>', 'themes').lists).toEqual([{ heading: null, rows: ['A', 'B'] }])
    expect(parseRows('<p>Lone</p><p>Open', 'themes').lists).toEqual([{ heading: null, rows: ['Lone', 'Open'] }])
  })

  it('takeaways missing a fixed heading get it, empty, so it has an Add', () => {
    expect(parseRows('<h3>Insights</h3><ul><li>A</li></ul>', 'takeaways').lists)
      .toEqual([{ heading: 'Insights', rows: ['A'] }, { heading: 'How This Should Inform Strategy', rows: [] }])
  })
})

describe('rowsToHtml', () => {
  it('rows nobody touched rebuild to the stored HTML exactly', () => {
    for (const [id, kind] of [['p-themes-pos', 'themes'], ['p-examples-pos', 'examples'], ['p-takeaways', 'takeaways'], ['p-themes-neu', 'themes']] as const) {
      expect(rowsToHtml(parseRows(drafted.get(id)!, kind), kind)).toBe(drafted.get(id))
    }
  })

  it('editing one row changes only that row; the others keep their bold and italic', () => {
    const r = parseRows('<ol><li><strong>Keep</strong> me</li><li>Old</li><li><em>Also</em> kept</li></ol>', 'themes')
    r.lists[0].rows[1] = 'New <em>one</em>'
    expect(rowsToHtml(r, 'themes')).toBe('<ol><li><strong>Keep</strong> me</li><li>New <em>one</em></li><li><em>Also</em> kept</li></ol>')
  })

  it('removing the last row saves the placeholder, never an empty box', () => {
    expect(rowsToHtml({ lists: [{ heading: null, rows: [] }], placeholder: null }, 'themes')).toBe('<p>No themes this month.</p>')
    expect(rowsToHtml({ lists: [{ heading: null, rows: [] }], placeholder: null }, 'examples')).toBe('<p>No examples this month.</p>')
  })

  it('a takeaways list emptied keeps its heading with no items', () => {
    const r = parseRows(drafted.get('p-takeaways')!, 'takeaways')
    r.lists[0].rows = []
    expect(rowsToHtml(r, 'takeaways')).toBe('<h3>Insights</h3><h3>How This Should Inform Strategy</h3><ul><li>Answer cost &amp; fees early.</li></ul>')
  })

  it('an example typed with its own quotes is never quoted twice', () => {
    const r = { lists: [{ heading: null, rows: ['“Curly”', '"Straight"', '&quot;Encoded&quot;', 'Bare'] }], placeholder: null }
    expect(rowsToHtml(r, 'examples')).toBe('<ul><li>“Curly”</li><li>“Straight”</li><li>“Encoded”</li><li>“Bare”</li></ul>')
  })

  it('a paragraph box that gets an edit is saved as the card\'s list', () => {
    const r = parseRows('<p>First</p><p>Second</p>', 'themes')
    r.lists[0].rows.push('Third')
    expect(rowsToHtml(r, 'themes')).toBe('<ol><li>First</li><li>Second</li><li>Third</li></ol>')
  })
})

describe('unquote', () => {
  it('strips one pair of outer quotes only', () => {
    expect(unquote('“Hi”')).toBe('Hi')
    expect(unquote('Say “hi” now')).toBe('Say “hi” now')
    expect(unquote('“Half')).toBe('“Half')
  })
})

describe('rowFromEditor', () => {
  it('keeps bold and italic, drops the paragraph', () => {
    expect(rowFromEditor('<p>A <strong>b</strong> <em>c</em></p>')).toBe('A <strong>b</strong> <em>c</em>')
  })
  it('drops headings, lists and links but keeps their text; paragraphs join with a line break', () => {
    expect(rowFromEditor('<h3>H</h3><ul><li><p>x</p></li></ul><p><a href="https://x.test">y</a></p>')).toBe('H<br>x<br>y')
  })
  it('leaves escaped text escaped', () => {
    expect(rowFromEditor('<p>a &lt;b&gt; &amp; c</p>')).toBe('a &lt;b&gt; &amp; c')
  })
  it('an empty editor is an empty row', () => {
    expect(rowFromEditor('<p></p>')).toBe('')
    expect(rowFromEditor('<p>  <br> </p>')).toBe('')
  })
})
