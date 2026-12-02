// lib/organic-social/social-listening/colors.ts
// The Social Listening tab's colours (spec docs/superpowers/specs/2026-11-19-social-listening-tab-design.md, section 9).
// Kept here, not in lib/constants.ts: CHART_COLORS.positive/neutral/negative are the delta colours and stay as they are.

/** Sentiment colours, as the approved mockup uses them (docs/social-listening/mock.template.html:25-27). */
export const SENTIMENT_COLORS = { pos: '#60FF80', neu: '#FFFC60', neg: '#FF4444' } as const

/** Media types are keyed by name; one Talkwalker does not list here, or a new one (TikTok, Threads), gets this. */
export const MEDIA_FALLBACK_COLOR = '#9CA3AF'
export const MEDIA_COLORS: Record<string, string> = {
  Facebook: '#39A0FF',
  Instagram: '#FF6B8A',
  X: '#60FDFF',
  LinkedIn: '#0A66C2',
  Reddit: '#FF4500',
  YouTube: '#FF0000',
  Blogs: '#FFFC60',
  'Online News Other': '#6034FF',
  Newspaper: '#B056D0',
  Magazine: '#96BF48',
  'Press Release': '#F2994A',
  Podcast: '#12CBC4',
  Substack: '#FF8C42',
  Other: '#596275',
}

export function mediaColor(media: string): string {
  return Object.prototype.hasOwnProperty.call(MEDIA_COLORS, media) ? MEDIA_COLORS[media] : MEDIA_FALLBACK_COLOR
}

/** The brand keyword cloud colours each theme by its sentiment in Talkwalker's own colours. These are the five the
 *  brand export uses (counted on the October export, 2026-11-19): two greens, one yellow, two reds. Any other colour
 *  makes no sentiment claim and keeps its own colour. The industry cloud's colours are decoration (25 one-off colours on
 *  the same export) and are never read as sentiment. */
const THEME_TONE: Record<string, 'pos' | 'neu' | 'neg'> = {
  '#1FCE6E': 'pos', '#4BD78B': 'pos', '#F2C100': 'neu', '#E74C3C': 'neg', '#EB6F63': 'neg',
}

export function themeTone(color: string): 'pos' | 'neu' | 'neg' | null {
  return THEME_TONE[color.trim().toUpperCase()] ?? null
}

/** The colour a brand theme is drawn in: its sentiment colour, or its own colour when the tone is unknown. */
export function brandThemeColor(color: string): string {
  const tone = themeTone(color)
  return tone ? SENTIMENT_COLORS[tone] : color
}

/** The kit's card colour (`--surface` in design/kit.module.css, the `.card` background): what the keyword cloud is drawn on. */
export const CARD_SURFACE = '#272727'

const HEX = /^#[0-9a-f]{6}$/i
/** What a colour that is not `#RRGGBB` is drawn in: a light grey, readable on the dark card. */
export const UNREADABLE_FALLBACK = '#E8E8E8'
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const luminance = (hex: string) => {
  const [r, g, b] = rgbOf(hex).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The WCAG contrast ratio of two `#RRGGBB` colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

/** A colour as it can be read on `bg`: kept exactly when it already reaches `min` (4.5:1, the normal text contrast),
 *  else mixed toward white in 2% steps, which keeps its hue, until it does. The industry keyword cloud draws each theme
 *  in the export's own colour this way (Savannah's walkthrough, 2026-12-02): Talkwalker's palette is made for white, and
 *  14 of November's 25 industry colours were under 4.5:1 on the dark card. The colour comes from the uploaded file, so
 *  anything that is not `#RRGGBB` is never used as given. */
export function readableOn(color: string, bg: string, min = 4.5): string {
  if (!HEX.test(color)) return UNREADABLE_FALLBACK
  if (contrast(color, bg) >= min) return color
  const rgb = rgbOf(color)
  for (let step = 1; step <= 50; step++) {
    const t = step / 50
    const mixed = `#${rgb.map((v) => Math.round(v + (255 - v) * t).toString(16).padStart(2, '0')).join('').toUpperCase()}`
    if (contrast(mixed, bg) >= min) return mixed
  }
  return '#FFFFFF'
}
