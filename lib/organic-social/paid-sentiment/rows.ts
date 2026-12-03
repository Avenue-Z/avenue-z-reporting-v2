// lib/organic-social/paid-sentiment/rows.ts
// Rows in one card (spec 2026-12-02-paid-ads-sentiment-design.md, D24): a Paid themes, examples or takeaways box read as
// lists of rows, so staff can edit, remove or add one item, and the box rebuilt from them. A row is the item's own inline
// HTML, never re-parsed or re-escaped, so a row nobody touched is saved exactly as it was stored. The stored HTML was
// sanitized on the server (lib/commentary/sanitize.ts: p, br, strong, em, ul, ol, li, h3, a), and the rebuilt box is
// sanitized again when it is saved, so this only splits and joins markup it already trusts. No DOM: it runs on the server
// render and in the browser alike.

export type RowsKind = 'themes' | 'examples' | 'takeaways'
/** `added`: a fixed takeaways heading the stored card did not have, listed only so staff can add to it; it is written
 *  only once it has a row (#618 item 2). */
export type RowList = { heading: string | null; rows: string[]; added?: true }
export type Rows = { lists: RowList[]; placeholder: string | null }

export const TAKEAWAY_HEADINGS = ['Insights', 'How This Should Inform Strategy'] as const
const PLACEHOLDER = { themes: 'No themes this month.', examples: 'No examples this month.' } as const

/** The listed Paid cards (drafts.ts builds them); every other box, p-data included, is a normal box. */
export function rowsKindOf(viewKey: string): RowsKind | null {
  const id = viewKey.split(':').at(-1) ?? ''
  if (id.startsWith('p-themes-')) return 'themes'
  if (id.startsWith('p-examples-')) return 'examples'
  if (id === 'p-takeaways') return 'takeaways'
  return null
}

type Block = { tag: string; inner: string; outer: string }

/** The top-level elements of trusted, well-formed HTML; loose text between them is a '#text' block. */
function blocks(html: string): Block[] {
  const out: Block[] = []
  const loose = (s: string) => { if (textOf(s)) out.push({ tag: '#text', inner: s.trim(), outer: s.trim() }) }
  const re = /<(\/?)([a-z][a-z0-9]*)\b[^>]*>/gi
  let depth = 0
  let open = ''
  let openAt = 0
  let innerAt = 0
  let last = 0
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const tag = m[2].toLowerCase()
    if (tag === 'br' || m[0].endsWith('/>')) continue // a line break is part of the text around it
    if (!m[1]) {
      if (depth === 0) { loose(html.slice(last, m.index)); open = tag; openAt = m.index; innerAt = m.index + m[0].length }
      depth++
    } else if (depth > 0) {
      depth--
      if (depth === 0) {
        last = m.index + m[0].length
        out.push({ tag: open, inner: html.slice(innerAt, m.index), outer: html.slice(openAt, last) })
      }
    }
  }
  if (depth === 0) loose(html.slice(last))
  // An element left open keeps everything after its start, so no item is ever dropped.
  else out.push({ tag: open, inner: html.slice(innerAt), outer: html.slice(openAt) })
  return out
}

/** A heading's or row's text, tags off. */
export const rowText = (html: string) => textOf(html)

const textOf = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&nbsp;| /g, ' ').trim()

/** An item's row: its text, or the text of the one paragraph the editor wrapped it in. */
function itemRow(inner: string): string {
  const b = blocks(inner)
  return b.length === 1 && b[0].tag === 'p' ? b[0].inner.trim() : inner.trim()
}

/** The card's own curly quotes off, one pair, if the row has both; straight quotes are left, because a comment can
 *  itself be a quote (#618 item 1). A quote inside the text stays. */
export function unquote(row: string): string {
  const r = row.trim()
  return r.length >= 2 && r.startsWith('“') && r.endsWith('”') ? r.slice(1, -1) : r
}

/** What the row editor opens with: an example without the card's quotes, any other row as stored. */
export function editorValue(row: string, kind: RowsKind): string {
  return kind === 'examples' ? unquote(row) : row
}

/** The row the editor's HTML saves as (rowFromEditor), and for an example the card's curly quotes once: quotes typed
 *  around it are not doubled. Only the edited row is quoted here; a stored row is never re-quoted (#618 item 1). Empty
 *  when there is no text. */
export function editedRow(html: string, kind: RowsKind): string {
  const row = rowFromEditor(html)
  if (kind !== 'examples') return row
  const inner = unquote(row)
  return textOf(inner) ? `“${inner}”` : ''
}

export function parseRows(html: string, kind: RowsKind): Rows {
  const top = blocks(html)
  const only = top.length === 1 ? top[0] : null
  if (kind !== 'takeaways' && only?.tag === 'p' && textOf(only.inner) === PLACEHOLDER[kind]) {
    return { lists: [{ heading: null, rows: [] }], placeholder: textOf(only.inner) }
  }
  const lists: RowList[] = [{ heading: null, rows: [] }]
  for (const b of top) {
    const current = lists[lists.length - 1]
    if (b.tag === 'h3') lists.push({ heading: b.inner.trim(), rows: [] })
    else if (b.tag === 'ul' || b.tag === 'ol') current.rows.push(...blocks(b.inner).filter((li) => li.tag === 'li').map((li) => itemRow(li.inner)))
    else if (b.tag === 'p' || b.tag === '#text') { if (textOf(b.inner)) current.rows.push(b.inner.trim()) }
    else if (textOf(b.outer)) current.rows.push(b.outer.trim()) // a loose inline element
  }
  const kept = lists.filter((l, i) => i > 0 || l.rows.length > 0 || (kind !== 'takeaways' && lists.length === 1))
  if (kind === 'takeaways') {
    for (const h of TAKEAWAY_HEADINGS) {
      if (!kept.some((l) => l.heading !== null && textOf(l.heading).toLowerCase() === h.toLowerCase())) kept.push({ heading: h, rows: [], added: true })
    }
  }
  return { lists: kept, placeholder: null }
}

/** The box's HTML from its rows, each row exactly as given (an example carries its own quotes: editedRow), themes
 *  numbered. A stored heading is kept even when its list is empty; an added heading is written only once it has a row.
 *  A themes or examples box with no rows left is its placeholder, and a takeaways box with nothing left keeps the two
 *  fixed headings, so no box is ever saved empty. */
export function rowsToHtml(r: Rows, kind: RowsKind): string {
  const listTag = kind === 'themes' ? 'ol' : 'ul'
  const html = r.lists
    .filter((l) => !(l.added && l.rows.length === 0))
    .map((l) => `${l.heading !== null ? `<h3>${l.heading}</h3>` : ''}${l.rows.length ? `<${listTag}>${l.rows.map((row) => `<li>${row}</li>`).join('')}</${listTag}>` : ''}`)
    .join('')
  if (html !== '') return html
  return kind === 'takeaways' ? TAKEAWAY_HEADINGS.map((h) => `<h3>${h}</h3>`).join('') : `<p>${PLACEHOLDER[kind]}</p>`
}

/** A row from the editor's HTML: bold, italic and line breaks kept, every other tag dropped (its text stays), paragraphs
 *  joined by a line break, trimmed. Text stays escaped as the editor wrote it. Empty when there is no text. */
export function rowFromEditor(html: string): string {
  const flat = html
    .replace(/<\/(?:p|h3|li)>/gi, '<br>')
    .replace(/<(?!\/?(?:strong|em)>|br\s*\/?>)[^>]*>/gi, '')
    .replace(/<br\s*\/?>/gi, '<br>')
    .replace(/(?:\s*<br>\s*)+/g, '<br>')
    .replace(/^(?:\s|<br>)+|(?:\s|<br>)+$/g, '')
  return textOf(flat) ? flat : ''
}
