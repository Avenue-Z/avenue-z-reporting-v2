// lib/organic-social/social-listening/analysis-text.ts
// The analysis box's plain text, as the approved mockup takes it (docs/social-listening/mock.template.html, richText): a
// blank line between paragraphs, a line starting "# " is a heading. Stored as commentary HTML (p and h3, which the
// commentary sanitizer keeps), and turned back into the same text to edit. Pure.

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const unesc = (s: string) =>
  s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')

/** Text to HTML: each non-blank line is a paragraph, or a heading when it starts with "# ". Empty text is "". */
export function analysisTextToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (l.startsWith('# ') ? `<h3>${esc(l.slice(2).trim())}</h3>` : `<p>${esc(l)}</p>`))
    .join('')
}

/** HTML back to the editor's text: headings get "# ", blocks are separated by a blank line, list items become lines,
 *  any other tag is dropped. */
export function analysisHtmlToText(html: string): string {
  const blocks: string[] = []
  const re = /<(h3|p|li)[^>]*>([\s\S]*?)<\/\1>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(html)) !== null) {
    const inner = unesc(m[2].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).trim()
    if (!inner) continue
    blocks.push(m[1].toLowerCase() === 'h3' ? `# ${inner}` : inner)
  }
  if (blocks.length === 0) return unesc(html.replace(/<[^>]+>/g, '')).trim()
  return blocks.join('\n\n')
}

/** The name an editor is shown by: the first part of their email, capitalised (jane.doe@... is "Jane"). */
export function editorName(email: string | null | undefined): string {
  const first = (email ?? '').split('@')[0].split(/[._-]/)[0]
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : ''
}

/** The stored HTML as one part per `<h3>` heading, for the keyword appendix's side by side boxes (Savannah, 2026-12-01).
 *  Each part runs from its heading to the next. Text above the first heading stays with the first part, so a box never
 *  lacks a heading. No heading: one part, the whole HTML. Empty: none. Joining the parts gives the HTML back. */
export function splitAtHeadings(html: string): string[] {
  const parts = html.split(/(?=<h3[\s>])/i).filter(Boolean)
  if (parts.length >= 2 && !/^<h3[\s>]/i.test(parts[0])) return [parts[0] + parts[1], ...parts.slice(2)]
  return parts
}

/** The two keyword appendix boxes, by their view key. A plain string on purpose: the analysis box is a client component
 *  and its `labels` arrive as a serialized copy, so comparing those objects by identity never matches on the real page. */
export function isKeywordAppendix(viewKey: string): boolean {
  return /:(b|i)-keywords$/.test(viewKey)
}

const lineCount = (part: string) => (part.match(/<p[\s>]/gi) ?? []).length

/** Fewer lines than this always stay one column: a short list is never tall enough to split a page, and two or three
 *  keywords side by side read oddly (fresh-eyes review of #574, 2026-12-02). */
const MIN_LONG_LINES = 10

/** Which appendix boxes flow into two columns inside themselves: a part of at least `MIN_LONG_LINES` lines with more
 *  than one and a half times the lines of every other part, so the boxes balance and the appendix fits a PDF page
 *  (2026-12-01: industry's 28 keywords against 14 sources split across two pages). One part, or none, is never long. */
export function longParts(parts: readonly string[]): boolean[] {
  const counts = parts.map(lineCount)
  return counts.map((n, i) => {
    const others = counts.filter((_, j) => j !== i)
    return others.length > 0 && n >= MIN_LONG_LINES && n > 1.5 * Math.max(...others)
  })
}
