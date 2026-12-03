// Rows in one card (spec 2026-12-02-paid-ads-sentiment-design.md, D24). Made-up text only.
import { describe, expect, it } from 'vitest'
import { buildDrafts } from './drafts'
import { editedRow, editorValue, parseRows, rowFromEditor, rowsKindOf, rowsToHtml, unquote } from './rows'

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

  it('comment examples keep their stored quotes as rows, so an untouched row is saved exactly (#618 item 1)', () => {
    expect(parseRows(drafted.get('p-examples-pos')!, 'examples').lists[0].rows).toEqual(['\u201cThank you so much\u201d', '\u201cIt\'s great\u201d'])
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
      .toEqual([{ heading: 'Insights', rows: ['A'] }, { heading: 'How This Should Inform Strategy', rows: [], added: true }])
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

  it('an example that is itself a quote is saved exactly when a different row is edited (#618 item 1)', () => {
    const stored = '<ul><li>\u201c&quot;Thank you!&quot;\u201d</li><li>\u201cOther\u201d</li></ul>'
    const r = parseRows(stored, 'examples')
    r.lists[0].rows[1] = editedRow('<p>Edited</p>', 'examples')
    expect(rowsToHtml(r, 'examples')).toBe('<ul><li>\u201c&quot;Thank you!&quot;\u201d</li><li>\u201cEdited\u201d</li></ul>')
    expect(rowsToHtml(parseRows(stored, 'examples'), 'examples')).toBe(stored)
  })

  it('an example stored without quotes (an old hand edit) is not given quotes unless it is edited', () => {
    const stored = '<ul><li>Bare</li><li>\u201cQuoted\u201d</li></ul>'
    const r = parseRows(stored, 'examples')
    r.lists[0].rows[1] = editedRow('<p>New</p>', 'examples')
    expect(rowsToHtml(r, 'examples')).toBe('<ul><li>Bare</li><li>\u201cNew\u201d</li></ul>')
  })

  it('a takeaways card without the standard headings gains no empty headings when a row is saved (#618 item 2)', () => {
    const paras = parseRows('<p>Para one</p><p>Para two</p>', 'takeaways')
    paras.lists[0].rows[0] = 'Para one edited'
    expect(rowsToHtml(paras, 'takeaways')).toBe('<ul><li>Para one edited</li><li>Para two</li></ul>')
    const renamed = parseRows('<h3>Key insights</h3><ul><li>A</li></ul><h3>Strategy</h3><ul><li>B</li></ul>', 'takeaways')
    renamed.lists[0].rows[0] = 'A2'
    expect(rowsToHtml(renamed, 'takeaways')).toBe('<h3>Key insights</h3><ul><li>A2</li></ul><h3>Strategy</h3><ul><li>B</li></ul>')
  })

  it('a non-standard takeaways card with every row removed keeps the two headings, never an empty box', () => {
    const r = parseRows('<p>Only</p>', 'takeaways')
    r.lists[0].rows = []
    expect(rowsToHtml(r, 'takeaways')).toBe('<h3>Insights</h3><h3>How This Should Inform Strategy</h3>')
  })

  it('an added heading is written once it has a row, after the card\'s own lists', () => {
    const r = parseRows('<h3>Insights</h3><ul><li>A</li></ul>', 'takeaways')
    r.lists[1].rows.push('S')
    expect(rowsToHtml(r, 'takeaways')).toBe('<h3>Insights</h3><ul><li>A</li></ul><h3>How This Should Inform Strategy</h3><ul><li>S</li></ul>')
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
    expect(unquote('\u201cHalf')).toBe('\u201cHalf')
  })
  it('takes off only the deck\'s curly quotes; straight quotes can be part of the comment', () => {
    expect(unquote('"Straight"')).toBe('"Straight"')
    expect(unquote('&quot;Enc&quot;')).toBe('&quot;Enc&quot;')
  })
})

describe('editorValue and editedRow (the row editor\'s way in and out)', () => {
  it('an example opens without the card\'s curly quotes; other rows open as stored', () => {
    expect(editorValue('\u201cHi <em>there</em>\u201d', 'examples')).toBe('Hi <em>there</em>')
    expect(editorValue('\u201c&quot;Thank you!&quot;\u201d', 'examples')).toBe('&quot;Thank you!&quot;')
    expect(editorValue('\u201cTheme\u201d', 'themes')).toBe('\u201cTheme\u201d')
  })
  it('an edited example gets the card\'s curly quotes once; quotes typed around it are not doubled, straight ones are kept', () => {
    expect(editedRow('<p>\u201cCurly\u201d</p>', 'examples')).toBe('\u201cCurly\u201d')
    expect(editedRow('<p>"Straight"</p>', 'examples')).toBe('\u201c"Straight"\u201d')
    expect(editedRow('<p>&quot;Enc&quot;</p>', 'examples')).toBe('\u201c&quot;Enc&quot;\u201d')
    expect(editedRow('<p>Bare</p>', 'examples')).toBe('\u201cBare\u201d')
    expect(editedRow('<p>Theme <strong>b</strong></p>', 'themes')).toBe('Theme <strong>b</strong>')
  })
  it('an empty edit is an empty row, whatever the card', () => {
    expect(editedRow('<p> </p>', 'examples')).toBe('')
    expect(editedRow('<p>\u201c\u201d</p>', 'examples')).toBe('')
    expect(editedRow('<p></p>', 'themes')).toBe('')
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
