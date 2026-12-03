'use client'
// The Social Listening analysis editor (Savannah's walkthrough, 2026-12-02): bold, italic, a heading and lists, as the
// other Organic Social tabs' editor gives (commentary/commentary-editor.tsx), on real Tiptap. Made-up text only.
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SlRichText, trimTrailing } from './rich-text'

const TOOLS = ['Bold', 'Italic', 'Heading', 'Bulleted list', 'Numbered list']

// jsdom has no layout: a toolbar button focuses the editor, and ProseMirror then scrolls the cursor into view through
// Range.getClientRects, which jsdom lacks. An empty answer stands in for it here (test only; the browser has it).
beforeAll(() => {
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) }) as DOMRect
  }
})

/** A toolbar button once the editor exists (Tiptap creates it after the first render, immediatelyRender: false). */
const ready = async (name: string) => {
  const b = await screen.findByRole('button', { name })
  await waitFor(() => expect((b as HTMLButtonElement).disabled).toBe(false))
  return b
}

describe('SlRichText', () => {
  test('a row editor offers bold and italic only (spec D24)', async () => {
    render(<SlRichText label="Row text" initialHtml="<p>A made-up row.</p>" onChange={vi.fn()} tools={['Bold', 'Italic']} />)
    expect(await screen.findByRole('button', { name: 'Bold' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Italic' })).toBeTruthy()
    expect(screen.getAllByRole('button')).toHaveLength(2)
  })

  test('a toolbar with bold, italic, heading, bulleted and numbered lists', async () => {
    render(<SlRichText label="Analysis text" initialHtml="<p>A made-up line.</p>" onChange={vi.fn()} />)
    for (const name of TOOLS) expect(await screen.findByRole('button', { name })).toBeTruthy()
  })

  test('it starts from the saved HTML, in a text box named for the box', async () => {
    render(<SlRichText label="Analysis text" initialHtml="<h3>A heading</h3><p>A made-up line.</p>" onChange={vi.fn()} />)
    const box = await screen.findByRole('textbox', { name: 'Analysis text' })
    await waitFor(() => expect(box.innerHTML).toContain('<h3>A heading</h3>'))
    expect(box.textContent).toContain('A made-up line.')
  })

  test('Bulleted list turns the line into a bullet, and reports the list HTML', async () => {
    const onChange = vi.fn()
    render(<SlRichText label="Analysis text" initialHtml="<p>first point</p>" onChange={onChange} />)
    const b = await ready('Bulleted list')
    await act(async () => { fireEvent.click(b) })
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('<ul><li><p>first point</p></li></ul>'))
  })

  test('Paid key takeaways as the model drafts them come back whole after an edit: both headings, every item, the bold', async () => {
    // The model's markup (lib/organic-social/paid-sentiment/drafts.ts): two fixed headings, each over a bulleted list.
    const stored = '<h3>Insights</h3><ul><li>A <strong>bold</strong> point</li><li>Two</li></ul><h3>How This Should Inform Strategy</h3><ul><li>B</li></ul>'
    const onChange = vi.fn()
    render(<SlRichText label="Paid key takeaways text" initialHtml={stored} onChange={onChange} />)
    const b = await ready('Heading')
    // The cursor starts in "Insights": Heading off, then on again, is an edit that ends where it began.
    await act(async () => { fireEvent.click(b) })
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(expect.stringMatching(/^<p>Insights<\/p>/)))
    await act(async () => { fireEvent.click(b) })
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(
      '<h3>Insights</h3><ul><li><p>A <strong>bold</strong> point</p></li><li><p>Two</p></li></ul><h3>How This Should Inform Strategy</h3><ul><li><p>B</p></li></ul>'))
  })

  test('Heading turns the line into a heading', async () => {
    const onChange = vi.fn()
    render(<SlRichText label="Analysis text" initialHtml="<p>Keywords</p>" onChange={onChange} />)
    const b = await ready('Heading')
    await act(async () => { fireEvent.click(b) })
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('<h3>Keywords</h3>'))
    expect(b.getAttribute('aria-pressed')).toBe('true')
  })
})

describe('trimTrailing', () => {
  test('empty paragraphs at the end are dropped, and only there', () => {
    expect(trimTrailing('<ul><li><p>a</p></li></ul><p></p><p><br></p>')).toBe('<ul><li><p>a</p></li></ul>')
    expect(trimTrailing('<p>a</p><p></p><p>b</p>')).toBe('<p>a</p><p></p><p>b</p>')
    expect(trimTrailing('<p></p>')).toBe('')
  })
})
