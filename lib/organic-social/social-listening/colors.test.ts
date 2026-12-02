// The industry keyword cloud draws each theme in the export's own colour (Savannah's walkthrough, 2026-12-02), made
// readable on the dark card: Talkwalker's palette is for white, and 14 of November's 25 industry colours are under the
// normal 4.5:1 contrast on the card (#272727). Made-up and November palette colours only.
import { describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { CARD_SURFACE, contrast, readableOn } from './colors'

const CARD = '#272727'
// The 25 colours of the November 2026 industry export's Themes sheet (Talkwalker's palette, no client data).
const NOVEMBER = '#F7D794 #F3A683 #EA8685 #CF6A87 #B53471 #833471 #786FA6 #5758BB #778BEB #596275 #1B1464 #0652DD #1289A7 #63CDDA #12CBC4 #FDA7DF #D980FA #9980FA #5F51BF #2B5255 #211C9C #9ADA69 #514911 #1D6276 #CFAA64'.split(' ')
/** Hue in degrees, to check a lightened colour stays the same colour. */
const hue = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  if (d === 0) return 0
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return (h * 60 + 360) % 360
}

describe('contrast', () => {
  test('white on black is 21, a colour on itself is 1', () => {
    expect(contrast('#FFFFFF', '#000000')).toBeCloseTo(21, 5)
    expect(contrast(CARD, CARD)).toBeCloseTo(1, 5)
  })
})

describe('readableOn', () => {
  test('a colour already readable on the card is kept exactly', () => {
    for (const c of ['#F7D794', '#63CDDA', '#9ADA69']) expect(readableOn(c, CARD)).toBe(c)
  })
  test('every November colour ends at least 4.5:1 on the card', () => {
    for (const c of NOVEMBER) expect(contrast(readableOn(c, CARD), CARD)).toBeGreaterThanOrEqual(4.5)
  })
  test('a dark colour is lightened only as far as it needs, keeping its hue', () => {
    for (const c of ['#1B1464', '#B53471', '#0652DD', '#514911', '#1289A7']) {
      const out = readableOn(c, CARD)
      expect(out).not.toBe(c)
      expect(contrast(out, CARD)).toBeLessThan(5.2)
      expect(Math.abs(hue(out) - hue(c))).toBeLessThan(6)
    }
  })
  test('lower case is read and kept as given when readable', () => {
    expect(readableOn('#f7d794', CARD)).toBe('#f7d794')
    expect(contrast(readableOn('#1b1464', CARD), CARD)).toBeGreaterThanOrEqual(4.5)
  })
  test('anything that is not a #RRGGBB colour gets the readable fallback, never the raw text', () => {
    for (const bad of ['', 'red', '#FFF', '#GGGGGG', 'url(x)', '#1B1464; background:red']) expect(readableOn(bad, CARD)).toBe('#E8E8E8')
  })
})

describe('CARD_SURFACE', () => {
  test("is the kit's card colour, so the cloud is made readable on what it is drawn on", () => {
    const css = readFileSync('components/report-sections/organic-social/design/kit.module.css', 'utf8')
    expect(css).toMatch(new RegExp(`--surface:\\s*${CARD_SURFACE};`))
    expect(css).toMatch(/\.card \{[^}]*background: var\(--surface\)/)
  })
})
