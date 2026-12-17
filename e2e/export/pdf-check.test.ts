import { expect, test } from 'vitest'
import { cornerLevels, judgeCorners, parseBbox, printedContent, printedDifference, splitCardPages, strayAnnotationPages, type PdfText, type Word } from './pdf-check'

// A word at (x, y); width from its length, so neighbours on a line don't overlap.
const w = (text: string, x: number, y: number, page = 1): Word => ({ text, page, xMin: x, yMin: y, xMax: x + text.length * 5, yMax: y + 9 })
const pdf = (...words: Word[]): PdfText => ({ pages: [{ width: 792, height: 612 }, { width: 792, height: 612 }], words })
const same = (a: PdfText, b: PdfText) => printedDifference(a, b) === null

// A table whose wrapped header cells pdftotext reads in a different order on two renders of the same layout (seen on
// AEO Technical Audit, PDF export PR 4 acceptance): the cells' lines interleave by height, not by cell.
const stamp = (time: string, page = 1) => [w('Exported', 500, 40, page), w('Oct', 545, 40, page), w('9,', 565, 40, page), w('2026,', 580, 40, page), w(time, 610, 40, page), w('PM', 640, 40, page), w('EDT', 655, 40, page)]
const header = [w('URL', 40, 100), w('REDIRECTED', 300, 104), w('LOW-VALUE', 400, 100), w('ENDPOINT', 400, 110)]
const rows = [w('/robots.txt', 40, 130), w('206', 300, 130), w('/', 40, 145), w('186', 300, 145)]

test('two renders of the same layout compare equal, whatever order pdftotext reads them in', () => {
  expect(same(pdf(...stamp('12:12'), ...[...header].reverse(), ...rows), pdf(...stamp('12:12'), ...header, ...rows))).toBe(true)
})

test('a letter-spaced title split into words differently compares equal', () => {
  expect(same(pdf(w('TECHNI', 40, 60), w('CAL', 70, 60)), pdf(w('TECHNICAL', 40, 60)))).toBe(true)
})

test("sub-pixel jitter in a word's height keeps it on its line", () => {
  expect(same(pdf(w('A', 40, 60), w('B', 60, 60.07)), pdf(w('A', 40, 60.07), w('B', 60, 60)))).toBe(true)
})

// Thomas, #356 pdf-check.ts:67: the page start rounded to a whole point, so 60.46 vs 60.53 (the 0.07 pt jitter this check
// exists to absorb) read "60" vs "61". Starts now match within the line tolerance.
test('sub-pixel jitter in where a page starts is not a difference, even across a half point', () => {
  expect(same(pdf(w('Title', 40, 60.46, 2)), pdf(w('Title', 40, 60.53, 2)))).toBe(true)
})

test('the export time on page 1 is not compared; the rest of the stamp is', () => {
  expect(same(pdf(...stamp('12:12')), pdf(...stamp('12:13')))).toBe(true)
  expect(same(pdf(...stamp('12:12')), pdf(...stamp('12:12').map((s) => (s.text === 'Oct' ? { ...s, text: 'Nov' } : s))))).toBe(false)
})

// Thomas, #356 pdf-check.ts:66: the strip ran on every page, so a body line like "Exported at 3:15 PM" compared equal to
// "3:16 PM" on page 5. Only page 1's stamp is stripped.
test('a time on any later page is compared', () => {
  expect(same(pdf(...stamp('12:12', 2)), pdf(...stamp('12:13', 2)))).toBe(false)
})

test('a changed number is a difference, named by page and line', () => {
  const changed = rows.map((r) => (r.text === '206' ? { ...r, text: '207' } : r))
  expect(printedDifference(pdf(...header, ...rows), pdf(...header, ...changed))).toBe('page 1, line 4: "/robots.txt206" vs "/robots.txt207"')
})

test('an extra word is a difference', () => {
  expect(same(pdf(...header, ...rows, w('Draft', 40, 160)), pdf(...header, ...rows))).toBe(false)
})

test('two rows in a different order are a difference', () => {
  const swapped = rows.map((r) => ({ ...r, yMin: r.yMin === 130 ? 145 : 130 }))
  expect(same(pdf(...swapped), pdf(...rows))).toBe(false)
})

test('a page that starts lower is a difference, and the message says where', () => {
  expect(printedDifference(pdf(w('Title', 40, 60, 2)), pdf(w('Title', 40, 80, 2)))).toBe('page 2 starts at 60.0 vs 80.0 pt')
})

// Thomas, #356 pdf-check.ts:62: the grouping wasn't pinned; a 10 pt or 1000 pt tolerance, or anchoring on the line's last
// word, all passed. These fail on each.
test('a word that moved to the next line is a difference', () => {
  expect(same(pdf(w('A', 40, 60), w('B', 60, 60), w('C', 40, 72)), pdf(w('A', 40, 60), w('B', 60, 72), w('C', 40, 72)))).toBe(false)
})

test('words more than 2 pt apart in height are separate lines', () => {
  expect(printedContent(pdf(w('A', 40, 60), w('B', 60, 62.5)))[0].lines).toEqual(['A', 'B'])
})

test("a line is anchored on its first word, so heights can't chain: 0, 1.9 and 3.8 make two lines", () => {
  expect(printedContent(pdf(w('A', 40, 0), w('B', 60, 1.9), w('C', 80, 3.8)))[0].lines).toEqual(['AB', 'C'])
})

// Thomas, #356 (pre-existing): coordinates parsed with [\d.]+, so a negative one became NaN and outsideBox passed it.
test('a negative coordinate parses as a number', () => {
  const xml = '<doc><page width="792.000000" height="612.000000"><word xMin="-1.500000" yMin="10.000000" xMax="20.000000" yMax="19.000000">x</word></page></doc>'
  expect(parseBbox(xml).words[0]).toMatchObject({ xMin: -1.5, yMin: 10, page: 1 })
})

// pdftotext writes an apostrophe as &apos;; undecoded, every acceptance check for "Couldn't load…" silently never matched
// (found running the #352/#354 review fixes' acceptance).
test('an apostrophe and the other XML entities decode', () => {
  const xml = '<page width="792" height="612"><word xMin="1" yMin="1" xMax="2" yMax="2">Couldn&apos;t</word><word xMin="3" yMin="1" xMax="4" yMax="2">&lt;a&gt;&amp;&quot;&#39;</word></page>'
  expect(parseBbox(xml).words.map((w) => w.text)).toEqual(["Couldn't", '<a>&"\''])
})

// Spec 2026-10-13 §6: a page whose corner isn't dark printed a white frame (the old page.pdf margin) or a white page.
test('the four corner levels of a PGM page', () => {
  const w = 3, h = 2, px = [10, 200, 20, 30, 40, 250] // rows: [10 200 20] [30 40 250]
  const pgm = Buffer.concat([Buffer.from(`P5\n${w} ${h}\n255\n`), Buffer.from(px)])
  expect(cornerLevels(pgm)).toEqual([10, 20, 30, 250])
})

// Final review: the corner check could pass without testing anything. A truncated or garbled image must throw, not read as
// dark (undefined levels gave NaN, and NaN > limit is false); the header loop must stop at the end of the buffer.
test('a truncated or garbled PGM throws instead of reading as dark', () => {
  expect(() => cornerLevels(Buffer.from('P5\n3 2\n255\n'))).toThrow(/truncated/)
  expect(() => cornerLevels(Buffer.from('P5\n3'))).toThrow()
  expect(() => cornerLevels(Buffer.from('P5\nx y\n255\n123456'))).toThrow(/size/)
})

// Final review: with no page images the check passed; and a limit of 40 let a #272727 card (grey ≈ 39) in the corner of a
// page that lost its margin count as dark. Real margins measure 0.
test('corners are judged per page: every page must be imaged, and only near-black counts as dark', () => {
  expect(judgeCorners([[0, 0, 0, 0], [0, 3, 0, 0]], 2)).toEqual([])
  expect(judgeCorners([[0, 0, 0, 0], [39, 0, 0, 0]], 2)).toEqual([2])
  expect(() => judgeCorners([], 3)).toThrow(/3 pages, 0 page images/)
})

// YouTube's post cards, More stats open, printed taller than a page (staging, 2026-12-15): each row left its last lines,
// "View post" among them, on a page of their own.
test('a post card that starts on one page and ends on the next is named; whole cards are not', () => {
  const card = (page: number, y: number) => [w('More', 40, y, page), w('stats', 70, y, page)]
  const end = (page: number, y: number) => [w('View', 40, y, page), w('post', 65, y, page)]
  expect(splitCardPages(pdf(...card(1, 100), ...end(1, 300), ...card(2, 100), ...end(2, 300)))).toEqual([])
  expect(splitCardPages(pdf(...card(1, 100), ...end(2, 40)))).toEqual([1, 2])
})

// YouTube's graphs, 2026-12-16: the chart fitted at the foot of page 1 and its annotations printed at the top of page 2.
test("a page that opens with another page's annotations is named; a graph with its annotations under it is not", () => {
  const graph = (page: number, y: number) => [w('YouTube', 40, y, page), w('YouTube', 300, y + 200, page)]
  const entry = (page: number, y: number) => [w('11/25', 60, y, page), w('|', 90, y, page), w('1', 96, y, page)]
  expect(strayAnnotationPages(pdf(...graph(1, 60), ...entry(1, 300), ...graph(2, 60), ...entry(2, 300)))).toEqual([])
  expect(strayAnnotationPages(pdf(...graph(1, 250), ...entry(2, 60), ...graph(2, 120), ...entry(2, 400)))).toEqual([2])
})

// Paul, #832: a day shown only for its note prints the day alone, with no "|" (dayLabel). Its number badge prints 3pt lower.
test('a carried annotation that is only a day and its note is named too; a date or 24/7 inside a sentence is not', () => {
  const graph = (page: number, y: number) => [w('YouTube', 40, y, page), w('11/2', 105, y + 190, page), w('11/4', 150, y + 190, page)]
  const note = (page: number, y: number) => [w('3', 63, y + 3, page), w('11/26', 84, y, page), w('Holiday', 84, y + 15, page), w('push', 125, y + 15, page)]
  expect(strayAnnotationPages(pdf(...graph(1, 250), ...note(2, 60), ...graph(2, 120)))).toEqual([2])
  expect(strayAnnotationPages(pdf(...graph(1, 60), ...note(1, 300)))).toEqual([])
  const caption = [w('Open', 40, 200, 2), w('24/7', 65, 200, 2), w('from', 90, 200, 2), w('11/25', 115, 200, 2)]
  expect(strayAnnotationPages(pdf(...graph(1, 60), ...caption))).toEqual([])
})
