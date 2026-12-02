import { describe, expect, test } from 'vitest'
import { analysisHtmlToText, analysisTextToHtml, editorName, isKeywordAppendix, longParts, splitAtHeadings } from './analysis-text'

describe('analysis text', () => {
  test('lines become paragraphs, "# " lines headings, as the mockup reads them', () => {
    expect(analysisTextToHtml('# A made-up theme\nA made-up line.\n\nAnother one.')).toBe('<h3>A made-up theme</h3><p>A made-up line.</p><p>Another one.</p>')
  })
  test('text is escaped, never markup', () => {
    expect(analysisTextToHtml('<script>x</script> & "q"')).toBe('<p>&lt;script&gt;x&lt;/script&gt; &amp; &quot;q&quot;</p>')
  })
  test('empty or blank text is empty', () => {
    expect(analysisTextToHtml('  \n \r\n')).toBe('')
  })
  test('round trip: HTML back to the same text', () => {
    const text = '# Heading\n\nFirst line.\n\nSecond & last <b>.'
    expect(analysisHtmlToText(analysisTextToHtml(text))).toBe(text)
  })
  test('HTML from the rich editor still reads back: lists as lines, other tags dropped', () => {
    expect(analysisHtmlToText('<p>One <strong>bold</strong></p><ul><li>a</li><li>b</li></ul>')).toBe('One bold\n\na\n\nb')
    expect(analysisHtmlToText('plain')).toBe('plain')
  })
})

describe('editorName', () => {
  test('the first part of the email, capitalised', () => {
    expect(editorName('someone.else@avenuez.com')).toBe('Someone')
    expect(editorName('writer@avenuez.com')).toBe('Writer')
    expect(editorName(null)).toBe('')
  })
})

// The keyword appendix drawn one box per heading (Savannah, 2026-12-01). Made-up text only.
describe('splitAtHeadings', () => {
  const cases: [string, string[]][] = [
    ['', []],
    ['<p>a</p>', ['<p>a</p>']],
    ['<h3>Keywords</h3><p>a</p><h3>Source Inclusions</h3><p>b</p>', ['<h3>Keywords</h3><p>a</p>', '<h3>Source Inclusions</h3><p>b</p>']],
    ['<p>x</p><h3>K</h3><p>a</p>', ['<p>x</p><h3>K</h3><p>a</p>']],
    ['<p>x</p><h3>K</h3><p>a</p><h3>S</h3><p>b</p>', ['<p>x</p><h3>K</h3><p>a</p>', '<h3>S</h3><p>b</p>']],
    ['<h3>A</h3><p>1</p><h3>B</h3><p>2</p><h3>C</h3><p>3</p>', ['<h3>A</h3><p>1</p>', '<h3>B</h3><p>2</p>', '<h3>C</h3><p>3</p>']],
    ['<p>&lt;h3&gt;not a heading</p>', ['<p>&lt;h3&gt;not a heading</p>']],
  ]
  test('one part per heading, text above the first heading stays with it, nothing lost', () => {
    for (const [html, parts] of cases) {
      expect(splitAtHeadings(html), html).toEqual(parts)
      expect(splitAtHeadings(html).join('')).toBe(html)
    }
  })
})

describe('isKeywordAppendix', () => {
  test('only the two appendix boxes', () => {
    expect(isKeywordAppendix('organic-social:social-listening:b-keywords')).toBe(true)
    expect(isKeywordAppendix('organic-social:social-listening:i-keywords')).toBe(true)
    expect(isKeywordAppendix('organic-social:social-listening:b-kpis')).toBe(false)
    expect(isKeywordAppendix('organic-social:social-listening:i-takeaways')).toBe(false)
    expect(isKeywordAppendix('')).toBe(false)
  })
})

// A box much longer than its neighbours flows into two columns inside itself, so the boxes balance and the appendix fits a
// PDF page (2026-12-01: industry's 28 keywords against 14 sources split across two pages). Made-up text only.
describe('longParts', () => {
  const part = (lines: number) => `<h3>H</h3>${'<p>x</p>'.repeat(lines)}`
  test('a part with more than one and a half times the lines of every other part is long', () => {
    expect(longParts([part(28), part(14)])).toEqual([true, false])
    expect(longParts([part(14), part(28)])).toEqual([false, true])
    expect(longParts([part(22), part(14)])).toEqual([true, false])
    expect(longParts([part(30), part(14), part(10)])).toEqual([true, false, false])
  })
  test('parts of similar length stay one column', () => {
    expect(longParts([part(16), part(14)])).toEqual([false, false])
    expect(longParts([part(21), part(14)])).toEqual([false, false])
    expect(longParts([part(14), part(14)])).toEqual([false, false])
  })
  test('one part, or none, is never long', () => {
    expect(longParts([part(40)])).toEqual([false])
    expect(longParts([])).toEqual([])
  })
  test('a short list never flows into columns, however lopsided (fewer than 10 lines)', () => {
    expect(longParts([part(2), part(1)])).toEqual([false, false])
    expect(longParts([part(1), part(0)])).toEqual([false, false])
    expect(longParts([part(9), part(0)])).toEqual([false, false])
    expect(longParts([part(10), part(0)])).toEqual([true, false])
  })
})
