// The shared Organic Social design kit's charts, first used by the Social Listening tab. Ported from the mockup the team
// approved on 2026-11-19 (docs/social-listening/mock.template.html: change, kpi, lineChart, donut, legend, hbars, ytdColumns,
// pointLines, dailyStack, cloud). Plain SVG and HTML with the mockup's geometry and classes, so the page, the PDF and the
// mockup draw the same thing. Server-safe.
// The one change from the mockup: a year to date month with no data is a gap (no column, a break in the line), never a 0.
import type { ComponentProps, ReactNode } from 'react'
import type { KpiCard } from '@/components/charts/kpi-card'
import { HoverHint } from '@/components/charts/hover-hint'
import { roundDelta } from '@/lib/delta-rounding'
import { SENTIMENT_COLORS } from '@/lib/organic-social/social-listening/colors'
import type { SlPct, YtdPoint } from '@/lib/organic-social/social-listening/compare'
import type { SlDay } from '@/lib/organic-social/social-listening/types'
import type { SlCrossRow, SlMediaRow } from '@/lib/organic-social/social-listening/view-model'
import s from './kit.module.css'
import f from './frames.module.css'

type K = 'pos' | 'neu' | 'neg'
const KEYS: K[] = ['pos', 'neu', 'neg']
const NAME: Record<K, string> = { pos: 'Positive', neu: 'Neutral', neg: 'Negative' }
const SC = SENTIMENT_COLORS
/** The dash glyph KpiCard draws before a zero change and as its no-prior placeholder (kpi-card.tsx:67, :73). */
const DASH = '\u2014'
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const fmt = (n: number) => Math.round(n).toLocaleString('en-US')
const short = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : fmt(v))
const pct1 = (a: number, b: number) => (b > 0 ? Math.round((1000 * a) / b) / 10 : 0)
const dayLabel = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`

// How wide a chart label is, in the chart's own units. The glyph widths of the kit font (Nunito Sans, on screen and in the
// PDF), in ems, measured in Chrome on staging (2026-12-03) at weight 800: heavier is wider, so this is the widest case for
// every label the charts print at 400, 700 or 800. A character not in the table counts as wider than any in it.
const ADV: Record<string, number> = {
  '0': 0.6, '1': 0.6, '2': 0.6, '3': 0.6, '4': 0.6, '5': 0.6, '6': 0.6, '7': 0.6, '8': 0.6, '9': 0.6,
  ' ': 0.278, '%': 0.954, '+': 0.6, ',': 0.26, '-': 0.44, '.': 0.26,
  A: 0.753, B: 0.695, D: 0.774, F: 0.57, J: 0.373, K: 0.687, M: 0.876, N: 0.753, O: 0.796, S: 0.641,
  a: 0.557, b: 0.61, c: 0.478, e: 0.549, g: 0.615, k: 0.558, l: 0.333, n: 0.595, o: 0.589, p: 0.61, r: 0.412, t: 0.404,
  u: 0.59, v: 0.534, y: 0.533,
}
const ADV_OTHER = 0.9
export function textWidth(text: string, fontSize: number): number {
  let em = 0
  for (const ch of text) em += ADV[ch] ?? ADV_OTHER
  return em * fontSize
}
/** A label's x, moved sideways the least it takes so its box sits between `lo` and W - 2. A label that already fits keeps
 *  its x, so only a label that would be cut moves (Thomas, 2026-12-03: the last date read "Nov 3"). */
export function fitX(x: number, width: number, anchor: 'start' | 'middle' | 'end', W: number, lo = 2): number {
  const off = anchor === 'end' ? width : anchor === 'middle' ? width / 2 : 0
  return Math.min(Math.max(x - off, lo), W - 2 - width) + off
}

// The widest date a daily chart prints at 11px ("May 31") is about 37 wide in the chart's own units. 50 between two dates'
// centres leaves a clear gap even after fitX moves the last date up to 5 inward from the right edge.
const AXIS_GAP = 50
/** Which days get a date under a daily chart, given the space between two neighbouring days. Every 7th day from the first
 *  and the last day, as before, except a date that would sit closer than AXIS_GAP to the last one is left out (a 30-day
 *  month printed "Nov 29Nov 30", Thomas 2026-12-03), and a long range steps by whole weeks until the dates fit. */
export function dayTicks(n: number, perDay: number): number[] {
  if (n <= 0) return []
  const step = 7 * Math.max(1, Math.ceil(AXIS_GAP / (7 * perDay)))
  const out: number[] = []
  for (let i = 0; i < n - 1; i += step) if ((n - 1 - i) * perDay >= AXIS_GAP) out.push(i)
  out.push(n - 1)
  return out
}
const monthShort = (key: string) => MONTHS[Number(key.slice(5, 7)) - 1] ?? key

function niceStep(raw: number): number {
  if (!(raw > 0)) return 1
  const p = Math.pow(10, Math.floor(Math.log10(raw)))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= raw) return m * p
  return 10 * p
}

/** A change line: the arrow from the number, the colour from whether up is good. `%` changes round as the tiles do
 *  (roundDelta: whole from 1%, one decimal under); points keep one decimal. Missing: "n/a".
 *  Three options let a kit tile read exactly as the shared KpiCard (components/charts/kpi-card.tsx), which every Organic
 *  Social tile uses today; absent, the line is as before, so Social Listening is unchanged:
 *  - `noPrior` replaces "n/a" (KpiCard's `comparisonExpected` placeholder is the dash glyph, kpi-card.tsx:73);
 *  - `zeroDash` puts that dash before a zero change (kpi-card.tsx:67);
 *  - `oneDecimal` shows a `%` change unrounded at one decimal, as KpiCard does without `wholeDelta` (kpi-card.tsx:41, :68),
 *    so 12.34 reads 12.3 and 0.04 reads 0.0 with an up arrow. Points already keep one decimal. */
export function Change({ v, unit, label, invert, neutral, noPrior, zeroDash, oneDecimal }: {
  v: number | null | undefined; unit: '%' | 'pts'; label: string; invert?: boolean; neutral?: boolean
  noPrior?: string; zeroDash?: boolean; oneDecimal?: boolean
}) {
  if (v === null || v === undefined) {
    if (noPrior !== undefined) return <span className={s.flat}>{`${noPrior} ${label}`}</span>
    return <span className={s.flat}>n/a {label}</span>
  }
  const exact = unit === '%' && oneDecimal === true
  const r = exact ? v : unit === '%' ? roundDelta(v) : Math.round(Math.abs(v) * 10) / 10 * Math.sign(v)
  const size = Math.abs(r)
  const shown = exact ? size.toFixed(1) : unit === '%' ? (size >= 1 ? size.toFixed(0) : size.toFixed(1)) : size.toFixed(1)
  if (size === 0) {
    if (zeroDash || exact) return <span className={s.flat}>{`${zeroDash ? `${DASH} ` : ''}${exact ? '0.0' : '0'}${unit === '%' ? '%' : ' pts'} ${label}`}</span>
    return <span className={s.flat}>0{unit === '%' ? '%' : ' pts'} {label}</span>
  }
  const up = r > 0
  const good = neutral ? null : invert ? !up : up
  return <span className={good === null ? s.flat : good ? s.up : s.down}>{up ? '↑' : '↓'} {shown}{unit === '%' ? '%' : ' pts'} {label}</span>
}

/** A tile. `tooltip` draws the shared hover hint beside the title, as KpiCard does (kpi-card.tsx:49); `noChange` drops
 *  the change line, as KpiCard does when there is no delta and no comparison is expected; `noPrior`, `zeroDash` and
 *  `oneDecimal` are passed to `Change`. All absent: the tile is as before. */
export function Kpi({ title, value, delta, unit = '%', label, sub, invert, neutral, tooltip, noPrior, zeroDash, noChange, oneDecimal, tone, valueSize }: {
  title: string; value: string; delta: number | null | undefined; unit?: '%' | 'pts'; label: string; sub?: string; invert?: boolean; neutral?: boolean
  tooltip?: string; noPrior?: string; zeroDash?: boolean; noChange?: boolean; oneDecimal?: boolean
  /** A sentiment dot before the title (the Paid Ads Sentiment tiles). Absent: the tile draws exactly as before. */
  tone?: 'pos' | 'neu' | 'neg'
  /** The value's font size in px, for a value too long for its tile. Absent: the kit's own (30px). */
  valueSize?: number
}) {
  return (
    <div className={s.kpi} data-export-block="">
      {tone ? (
        <div className={s.th}><span className={s.toneDot} data-tone={tone} aria-hidden="true" /><p className={s.t}>{title}</p>{tooltip && <HoverHint text={tooltip} />}</div>
      ) : tooltip ? (
        <div className={s.th}><p className={s.t}>{title}</p><HoverHint text={tooltip} /></div>
      ) : (
        <p className={s.t}>{title}</p>
      )}
      <p className={s.v} {...(valueSize ? { style: { fontSize: valueSize } } : {})}>{value}</p>
      {!noChange && (
        <p className={s.d}><Change v={delta} unit={unit} label={label} invert={invert} neutral={neutral} noPrior={noPrior} zeroDash={zeroDash} oneDecimal={oneDecimal} /></p>
      )}
      {sub && <p className={s.s}>{sub}</p>}
    </div>
  )
}

/** The kit tile for a part that draws KpiCard today: it takes KpiCard's props and reads exactly as KpiCard does, the
 *  same title, hint, value, change line (arrow, precision, dash, label) and note, with the change coloured the same way.
 *  `kpi-tile.test.tsx` proves that across every combination of KpiCard's props. So a new part version swaps KpiCard for
 *  KpiTile and changes the look only. */
export function KpiTile({ title, value, delta, invertDelta, prefix, suffix, tooltip, deltaLabel = 'vs prior period', comparisonExpected, subValue, wholeDelta, valueSize }: ComponentProps<typeof KpiCard> & { valueSize?: number }) {
  return (
    <Kpi
      title={title}
      value={`${prefix ?? ''}${typeof value === 'number' ? value.toLocaleString() : value}${suffix ?? ''}`}
      delta={delta}
      label={deltaLabel}
      invert={invertDelta}
      tooltip={tooltip}
      noPrior={DASH}
      zeroDash
      oneDecimal={!wholeDelta}
      noChange={delta === undefined && !comparisonExpected}
      sub={subValue}
      {...(valueSize ? { valueSize } : {})}
    />
  )
}

export function Key({ items }: { items: { name: string; color: string }[] }) {
  return <div className={s.key}>{items.map((i) => <span key={i.name}><i style={{ background: i.color }} />{i.name}</span>)}</div>
}
const SENT_KEY = KEYS.map((k) => ({ name: NAME[k], color: SC[k] }))

/** Results over time: the line, its fill, the grid and the peak labelled. */
/** An approved note drawn on a graph (plan 2026-11-24, Unit E): its day (yyyy-mm-dd) or month (yyyy-mm), its number, its
 *  label and text. Built by lib/organic-social/social-listening/notes.ts. */
export type ChartMark = { at: string; n: number; label: string; text: string }

/** A label's box in the chart's units, as Chrome's getBBox gives it in the kit font (measured on staging, 2026-12-03): from
 *  1.006 of the font size above the baseline to 0.362 below it, as wide as textWidth says. */
type LabelBox = { l: number; r: number; t: number; b: number }
function labelBox(text: string, x: number, y: number, fontSize: number, anchor: 'start' | 'middle' | 'end'): LabelBox {
  const w = textWidth(text, fontSize), l = anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x
  return { l, r: l + w, t: y - 1.006 * fontSize, b: y + 0.362 * fontSize }
}

/** The dashed line from y0 to y1 at x, in pieces that stop 2 short of every label it would cross. */
function lineAround(x: number, y0: number, y1: number, avoid: readonly LabelBox[]): [number, number][] {
  const cuts = avoid.filter((b) => b.l - 2 < x && x < b.r + 2).map((b) => [b.t - 2, b.b + 2] as const).sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  let from = y0
  for (const [t, b] of cuts) {
    if (t > from) out.push([from, Math.min(t, y1)])
    from = Math.max(from, b)
    if (from >= y1) break
  }
  if (from < y1) out.push([from, y1])
  return out.filter(([a, b]) => b - a > 0.5)
}

/** The marks drawn on one graph: for each note on a key the graph draws, a numbered dot at `top` over a dashed line down to
 *  `bottom`, the note as its hover text (an SVG title). The line breaks around any label in `avoid`, so it never strikes
 *  through a number. With no mark it renders nothing, so the graph is unchanged. */
function NoteMarks({ marks, xOf, top, bottom, avoid = [] }: { marks: readonly ChartMark[]; xOf: (at: string) => number | null; top: number; bottom: number; avoid?: readonly LabelBox[] }) {
  if (marks.length === 0) return null
  return (
    <>
      {marks.map((m) => {
        const x = xOf(m.at)
        if (x === null) return null
        return (
          <g key={`note-${m.at}`} data-note-mark="">
            <title>{`${m.n}. ${m.label}: ${m.text}`}</title>
            {lineAround(x, top + 9, bottom, avoid).map(([a, b]) => <line key={a} className={f.noteLine} x1={x} x2={x} y1={a} y2={b} />)}
            <circle className={f.noteDot} cx={x} cy={top} r={9} />
            <text className={f.noteNum} x={x} y={top + 4} fontSize={11} textAnchor="middle">{m.n}</text>
          </g>
        )
      })}
    </>
  )
}

/** The marks whose key the graph draws. */
const drawnMarks = (marks: readonly ChartMark[] | undefined, keys: readonly string[]) => (marks ?? []).filter((m) => keys.includes(m.at))

export function LineChart({ days, color, id, marks }: { days: SlDay[]; color: string; id: string; marks?: readonly ChartMark[] }) {
  // A noted graph starts its plot lower, so the top of the scale stays clear of a note's dot on the first days.
  const shown = drawnMarks(marks, days.map((d) => d.day))
  const W = 960, H = 240, L = 48, R = 16, T = shown.length > 0 ? 30 : 24, B = 30
  const values = days.map((d) => d.results)
  if (values.length === 0) return null
  const max = Math.max(...values, 1)
  const step = niceStep((max * 1.15) / 4), top = step * Math.ceil((max * 1.15) / step)
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(values.length - 1, 1)
  const y = (v: number) => T + (H - T - B) * (1 - v / top)
  const grid: ReactNode[] = []
  for (let v = 0; v <= top + 1e-9; v += step) {
    grid.push(<line key={`g${v}`} className={s.gridLine} x1={L} x2={W - R} y1={y(v)} y2={y(v)} />)
    grid.push(<text key={`t${v}`} className={s.tMuted} x={L - 8} y={y(v) + 4} fontSize={11} textAnchor="end">{short(v)}</text>)
  }
  for (const i of dayTicks(days.length, (W - L - R) / Math.max(days.length - 1, 1))) {
    const label = dayLabel(days[i].day)
    grid.push(<text key={`x${i}`} className={s.tMuted} x={fitX(x(i), textWidth(label, 11), 'middle', W)} y={H - 8} fontSize={11} textAnchor="middle">{label}</text>)
  }
  const pts = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const area = `M${x(0)},${y(0)} L${pts.replace(/ /g, ' L')} L${x(values.length - 1)},${y(0)} Z`
  const pk = values.indexOf(Math.max(...values))
  const anchor = pk > values.length - 4 ? 'end' : pk < 3 ? 'start' : 'middle'
  const peak = `${fmt(values[pk])} on ${dayLabel(days[pk].day)}`
  // The peak label stays right of the plot's start, clear of the scale labels (they end at L - 8): with lo at 2 a peak on
  // the first days slid left onto them (Paul, #633). The note's line uses the same peakX, so it still breaks around it.
  const peakX = fitX(x(pk), textWidth(peak, 12), anchor, W, L + 2)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Results per day, peak ${fmt(values[pk])} on ${dayLabel(days[pk].day)}`}>
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity={0.35} /><stop offset="1" stopColor={color} stopOpacity={0} /></linearGradient></defs>
      {grid}
      <path d={area} fill={`url(#${id})`} />
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2.5} strokeLinejoin="round" />
      <NoteMarks marks={shown} xOf={(at) => x(days.findIndex((d) => d.day === at))} top={11} bottom={H - B} avoid={[labelBox(peak, peakX, y(values[pk]) - 12, 12, anchor)]} />
      <circle cx={x(pk)} cy={y(values[pk])} r={5} fill={color} stroke="#272727" strokeWidth={2} />
      <text className={s.tFg} x={peakX} y={y(values[pk]) - 12} fontSize={12} fontWeight={800} textAnchor={anchor}>{peak}</text>
    </svg>
  )
}

export function Donut({ counts, centerLabel = 'results' }: { counts: Record<K, number>; centerLabel?: string }) {
  const total = counts.pos + counts.neu + counts.neg
  const r = 62, c = 2 * Math.PI * r
  const lens = KEYS.map((k) => (total > 0 ? (c * counts[k]) / total : 0))
  const segs = KEYS.map((k, i) => {
    const off = lens.slice(0, i).reduce((a, b) => a + b, 0)
    return <circle key={k} cx={84} cy={84} r={r} fill="none" stroke={SC[k]} strokeWidth={28} strokeDasharray={`${lens[i]} ${c - lens[i]}`} strokeDashoffset={-off} transform="rotate(-90 84 84)" />
  })
  return (
    <svg viewBox="0 0 168 168" role="img" aria-label={KEYS.map((k) => `${NAME[k]} ${pct1(counts[k], total)}%`).join(', ')}>
      {segs}
      <text className={s.tFg} x={84} y={84} fontSize={22} fontWeight={800} textAnchor="middle">{fmt(total)}</text>
      <text className={s.tMuted} x={84} y={102} fontSize={11} textAnchor="middle">{centerLabel}</text>
    </svg>
  )
}

/** The donut's legend: each sentiment with its count, its share and, when given, its points change. */
export function Legend({ counts, pct, changes, label }: { counts: Record<K, number>; pct: SlPct; changes?: Record<K, number | null> | null; label?: string }) {
  return (
    <ul className={s.legend}>
      {KEYS.map((k) => (
        <li key={k}>
          <span className={s.sw} style={{ background: SC[k] }} />
          <span>{NAME[k]} <span className={s.mutedText}>({fmt(counts[k])})</span></span>
          <span className={s.num}>{pct[k]}%</span>
          {changes && <span className={s.chg}><Change v={changes[k]} unit="pts" label={label ?? ''} invert={k === 'neg'} neutral={k === 'neu'} /></span>}
        </li>
      ))}
    </ul>
  )
}

/** Every segment's number, on one line under its bar: a segment too narrow to print its share showed it only on hover, and
 *  never in the PDF (Savannah and Thomas, 2026-12-01). No segments, no line. */
function SegLine({ items }: { items: string[] }) {
  return items.length > 0 ? <p className={s.segLine}>{items.join(' · ')}</p> : null
}

/** A share on the line: a slice with results that rounds to zero reads "<1%" (or "<0.1%" at one decimal), never "0%" (Paul, #567
 *  review). Only slices with results reach this. */
const atLeast = (rounded: number, floor: string) => (rounded === 0 ? `<${floor}%` : `${rounded}%`)

/** Sentiment by media type: one stacked bar per type, the share printed inside a segment of 9% or more, and every share on
 *  a line under the bar. */
export function HBars({ rows }: { rows: SlCrossRow[] }) {
  return (
    <>
      <div className={s.hbars}>
        {rows.map((r) => (
          <div key={r.media} className={s.hrow}>
            <div className={s.lab} title={r.media}>{r.media}<span>{fmt(r.total)}</span></div>
            <div className={s.hcell}>
              <div className={s.hbar} role="img" aria-label={`${r.media}: ${KEYS.map((k) => `${NAME[k]} ${fmt(r[k])}`).join(', ')}`}>
                {KEYS.map((k) => {
                  const p = r.total > 0 ? (100 * r[k]) / r.total : 0
                  return p > 0 ? <i key={k} style={{ width: `${p}%`, background: SC[k] }} title={`${NAME[k]}: ${fmt(r[k])}`}>{p >= 9 ? `${Math.round(p)}%` : ''}</i> : null
                })}
              </div>
              <SegLine items={KEYS.filter((k) => r[k] > 0).map((k) => `${NAME[k]} ${atLeast(Math.round((100 * r[k]) / r.total), '1')}`)} />
            </div>
          </div>
        ))}
      </div>
      <Key items={SENT_KEY} />
    </>
  )
}

/** Where each sentiment came from (the October deck's slide 10, plan 2026-11-24 F10): one 100% bar per sentiment, labelled with
 *  its result count, split by media type in volume order (`rows` as the view model sorts them), each type in its own colour,
 *  the share printed in a light pill when its segment is 9% or more, every share on a line under the bar, and a key of the
 *  media types. A sentiment with no results is an empty bar with no line. */
export function SentimentByMedia({ rows, colorFor }: { rows: SlCrossRow[]; colorFor: (media: string) => string }) {
  return (
    <>
      <div className={s.hbars}>
        {KEYS.map((k) => {
          const total = rows.reduce((a, r) => a + r[k], 0)
          const parts = rows.filter((r) => r[k] > 0).map((r) => ({ media: r.media, share: total > 0 ? (100 * r[k]) / total : 0 }))
          return (
            <div key={k} className={s.hrow}>
              <div className={s.lab}>{NAME[k]} ({fmt(total)})</div>
              <div className={s.hcell}>
                <div className={s.hbar} role="img" aria-label={`${NAME[k]}: ${parts.map((p) => `${p.media} ${pct1(p.share, 100)}%`).join(', ')}`}>
                  {parts.map((p) => (
                    <i key={p.media} style={{ width: `${p.share}%`, background: colorFor(p.media) }} title={`${p.media}: ${pct1(p.share, 100)}%`}>
                      {p.share >= 9 ? <b className={f.segPill}>{`${pct1(p.share, 100)}%`}</b> : ''}
                    </i>
                  ))}
                </div>
                <SegLine items={parts.map((p) => `${p.media} ${atLeast(pct1(p.share, 100), '0.1')}`)} />
              </div>
            </div>
          )
        })}
      </div>
      <Key items={rows.map((r) => ({ name: r.media, color: colorFor(r.media) }))} />
    </>
  )
}

/** Share of media types: a cyan bar, the share and the change against last month (the report as delivered, else its export),
 *  coloured as the tiles' change line: up in green, down in red (2026-11-24, Jasmine on the call; it was grey before). */
export function MediaShare({ rows }: { rows: SlMediaRow[] }) {
  const max = Math.max(1, ...rows.map((r) => r.count))
  return (
    <div>
      <div className={s.mhead}><span>Media type</span><span>Share</span><span>%</span><span>Change</span></div>
      {rows.map((r) => (
        <div key={r.media} className={s.mrow}>
          <span className={s.lab} title={r.media}>{r.media} <span>{fmt(r.count)}</span></span>
          <span className={s.track}><i style={{ width: `${(100 * r.count) / max}%` }} /></span>
          <span className={s.pct}>{r.pct}%</span>
          <span className={s.chg}>{r.change === null ? <span className={s.flat}>n/a</span> : <Change v={r.change} unit="%" label="" />}</span>
        </div>
      ))}
    </div>
  )
}

/** The year to date columns' rule for a share too small for its segment (under 16 tall, 0 included): it is printed on a row
 *  under its column, in its sentiment's colour, in the column's order from the bottom, so no value disappears (the audit of
 *  the November charts, 2026-12-03: negative 8, 7 and 5 printed nothing). The row sits between the columns and the month
 *  names; a column whose shares all fit leaves it empty. */
function smallShares(key: string, cx: number, y: number, items: readonly { v: number; color: string }[]): ReactNode[] {
  const GAP = 6, ws = items.map((it) => textWidth(String(it.v), 11))
  let at = cx - (ws.reduce((a, b) => a + b, 0) + GAP * Math.max(items.length - 1, 0)) / 2
  return items.map((it, k) => {
    const x = at
    at += ws[k] + GAP
    return <text key={`${key}s${k}`} className={s.tFg} style={{ fill: it.color }} x={x} y={y} fontSize={11} fontWeight={700} textAnchor="start">{it.v}</text>
  })
}

/** Year to date: one 100% column per month, each share printed inside when there is room; the last month in bold. A month
 *  with no data has no column. */
export function YtdColumns({ points, aria, marks }: { points: YtdPoint[]; aria: string; marks?: readonly ChartMark[] }) {
  const shown = drawnMarks(marks, points.map((p) => p.month))
  // A noted graph leaves room above the columns for the marks' dots; without one the geometry is the mockup's.
  // B leaves a row under the columns for the shares too small to print inside them (smallShares); the columns keep their height.
  const W = 960, H = 268, L = 8, R = 8, T = shown.length > 0 ? 26 : 8, B = 46
  const n = Math.max(points.length, 1)
  const slot = (W - L - R) / n, bw = Math.min(64, slot * 0.62)
  const out: ReactNode[] = []
  points.forEach((p, i) => {
    const cx = L + slot * i + slot / 2
    if (p.value) {
      const tr = [p.value.pos, p.value.neu, p.value.neg]
      const tot = tr[0] + tr[1] + tr[2] || 1
      const small: { v: number; color: string }[] = []
      let yb = H - B
      tr.forEach((v, j) => {
        const h = ((H - B - T) * v) / tot
        const ytop = yb - h
        out.push(<rect key={`r${i}${j}`} x={cx - bw / 2} y={ytop} width={bw} height={Math.max(h - 1, 0)} rx={3} style={{ fill: SC[KEYS[j]] }} />)
        if (h >= 16) out.push(<text key={`v${i}${j}`} className={s.tSeg} x={cx} y={ytop + h / 2 + 4} fontSize={11} textAnchor="middle">{v}</text>)
        else small.push({ v, color: SC[KEYS[j]] })
        yb = ytop
      })
      // A month whose shares are all 0 (0 results that month) prints nothing under it, as before the row existed (Paul, #633).
      if (tr.some((v) => v !== 0)) out.push(...smallShares(`m${i}`, cx, H - B + 15, small))
    }
    out.push(<text key={`m${i}`} className={s.tMuted} x={cx} y={H - 8} fontSize={12} textAnchor="middle" fontWeight={i === points.length - 1 ? 800 : 400}>{monthShort(p.month)}</text>)
  })
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={aria}>
        {/* Its dot sits above the columns and its line stops at their top, so it never runs through a number. */}
        <NoteMarks marks={shown} xOf={(at) => L + slot * points.findIndex((p) => p.month === at) + slot / 2} top={11} bottom={T} />
        {out}
      </svg>
      <Key items={SENT_KEY} />
    </>
  )
}

/** Positive + neutral's columns view (plan 2026-11-24, Unit C; Savannah's list asks for the toggle on all three year to date
 *  charts): one column a month, positive + neutral at the bottom, negative on top, each share printed when there is room, the
 *  last month in bold. Each column is scaled to its own two shares, as YtdColumns is, since whole percents can sum to 99 or
 *  101. A month with no data has no column. */
export function PosNeuColumns({ months, posNeu, neg, marks }: { months: string[]; posNeu: (number | null)[]; neg: (number | null)[]; marks?: readonly ChartMark[] }) {
  const shown = drawnMarks(marks, months)
  // As YtdColumns: a row under the columns for the shares too small to print inside them.
  const W = 960, H = 268, L = 8, R = 8, T = shown.length > 0 ? 26 : 8, B = 46
  const n = Math.max(months.length, 1)
  const slot = (W - L - R) / n, bw = Math.min(64, slot * 0.62)
  const out: ReactNode[] = []
  months.forEach((m, i) => {
    const cx = L + slot * i + slot / 2
    const a = posNeu[i], b = neg[i]
    if (a !== null && a !== undefined && b !== null && b !== undefined) {
      const tot = a + b || 1
      const small: { v: number; color: string }[] = []
      let yb = H - B
      ;([[a, SC.pos], [b, SC.neg]] as const).forEach(([v, color], j) => {
        const h = ((H - B - T) * v) / tot
        const ytop = yb - h
        out.push(<rect key={`r${i}${j}`} x={cx - bw / 2} y={ytop} width={bw} height={Math.max(h - 1, 0)} rx={3} style={{ fill: color }} />)
        if (h >= 16) out.push(<text key={`v${i}${j}`} className={s.tSeg} x={cx} y={ytop + h / 2 + 4} fontSize={11} textAnchor="middle">{v}</text>)
        else small.push({ v, color })
        yb = ytop
      })
      // As YtdColumns: both shares 0 prints nothing under the column.
      if (a !== 0 || b !== 0) out.push(...smallShares(`m${i}`, cx, H - B + 15, small))
    }
    out.push(<text key={`m${i}`} className={s.tMuted} x={cx} y={H - 8} fontSize={12} textAnchor="middle" fontWeight={i === months.length - 1 ? 800 : 400}>{monthShort(m)}</text>)
  })
  const aria = `Positive + neutral and negative by month: ${months.map((m, i) => {
    const a = posNeu[i], b = neg[i]
    return a === null || a === undefined || b === null || b === undefined ? `${monthShort(m)} no data` : `${monthShort(m)} ${a}% and ${b}%`
  }).join(', ')}`
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={aria}>
        {/* As on YtdColumns: the line stops at the top of the columns. */}
        <NoteMarks marks={shown} xOf={(at) => L + slot * months.indexOf(at) + slot / 2} top={11} bottom={T} />
        {out}
      </svg>
      <Key items={[{ name: 'Positive + neutral', color: SC.pos }, { name: 'Negative', color: SC.neg }]} />
    </>
  )
}

/** Year-to-date counts as columns, one per month, each labelled with its value: the shape of YtdColumns for a count
 *  (followers, views) rather than sentiment shares (plan docs/superpowers/plans/2026-11-23-os-design-phase1.md, Task 6).
 *  Scaled to the largest value. A month with no data is a gap (no column, its month still labelled), never a 0. */
export function CountColumns({ points, aria }: { points: { label: string; value: number | null }[]; aria: string }) {
  const W = 960, H = 250, L = 8, R = 8, T = 24, B = 28
  const n = Math.max(points.length, 1)
  const slot = (W - L - R) / n, bw = Math.min(64, slot * 0.62)
  const max = Math.max(0, ...points.map((p) => p.value ?? 0)) || 1
  const out: ReactNode[] = []
  points.forEach((p, i) => {
    const cx = L + slot * i + slot / 2
    if (p.value !== null) {
      const h = ((H - B - T) * Math.max(p.value, 0)) / max
      out.push(<rect key={`r${i}`} x={cx - bw / 2} y={H - B - h} width={bw} height={h} rx={3} style={{ fill: 'var(--cyan)' }} />)
      out.push(<text key={`v${i}`} className={s.tFg} x={cx} y={H - B - h - 6} fontSize={12} fontWeight={700} textAnchor="middle">{p.value.toLocaleString('en-US')}</text>)
    }
    out.push(<text key={`m${i}`} className={s.tMuted} x={cx} y={H - 8} fontSize={12} textAnchor="middle" fontWeight={i === points.length - 1 ? 800 : 400}>{p.label}</text>)
  })
  return <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={aria}>{out}</svg>
}

/** Label heights (SVG y of each label's baseline) moved apart so no two are closer than `gap`: sorted by height, each label
 *  sits at its own height or `gap` below the one above it, whichever is lower. A label past `max` then comes up to `max`,
 *  and each label above it moves up only as far as it must to stay `gap` clear of the one below, so labels clear of the
 *  bottom stay on their points (Paul, #594). A stack too tall to fit starts at `min` and runs past `max`. Returned in the
 *  input order. Where the lines cross, the numbers above and below the points used to land on each other (Savannah's
 *  walkthrough, 2026-12-02). */
export function spreadLabels(want: readonly number[], gap: number, min: number, max: number): number[] {
  const order = want.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y || a.i - b.i)
  const at: number[] = []
  order.forEach((o, k) => { at.push(k === 0 ? Math.max(o.y, min) : Math.max(o.y, at[k - 1] + gap)) })
  if (at.length > 0) {
    at[at.length - 1] = Math.min(at[at.length - 1], max)
    for (let k = at.length - 2; k >= 0; k--) at[k] = Math.min(at[k], at[k + 1] - gap)
  }
  if (at.length > 0 && at[0] < min) {
    at[0] = min
    for (let k = 1; k < at.length; k++) at[k] = Math.max(at[k], at[k - 1] + gap)
  }
  const out = new Array<number>(want.length)
  order.forEach((o, k) => { out[o.i] = at[k] })
  return out
}

// A line of 11px text, and the highest baseline that keeps a number inside the chart's top.
const LABEL_GAP = 13
const LABEL_MIN = 12

/** Where each of one month's numbers goes, as SVG baselines in the input order. The highest value's number sits 10px above
 *  its dot and the lowest value's 18px below its dot. A value between them goes on the side with more room before the
 *  next dot (above when it ties the value above it, below when it ties the one below), and once one number goes below,
 *  every lower one does too. Numbers above their dots stack upward and numbers below stack downward, a line of text
 *  apart, so a number is never pushed back onto its own dot (two values near 0% put the upper one above its dot), and
 *  they always read top to bottom in the order of the values. Each line used to have a fixed side (Negative always
 *  below), so wherever Negative was the higher line its number landed on the line under it, and that line's number on
 *  Negative (Savannah's walkthrough, 2026-12-02, second pass). */
export function placeLabels(vals: readonly number[], y: (v: number) => number, max: number, min = LABEL_MIN, gap = LABEL_GAP): number[] {
  // Highest value first; equal values keep their input order.
  const rank = vals.map((_, i) => i).sort((a, b) => vals[b] - vals[a] || a - b)
  let below = false
  const want = rank.map((i, r) => {
    const p = y(vals[i])
    if (r > 0 && !below) {
      if (r === rank.length - 1) below = true
      else {
        // Screen distance to the dot above and to the dot below.
        const up = p - y(vals[rank[r - 1]]), down = y(vals[rank[r + 1]]) - p
        below = up !== 0 && (down === 0 || down > up)
      }
    }
    return below ? p + 18 : p - 10
  })
  // Numbers below their dots stack downward. When that stack would run past the month names (two values near 0%), its
  // top number goes above its dot instead, one at a time, so the bottom edge never pushes a number back onto its dot.
  // Each number counts as held at the bottom edge, as spreadLabels holds the last one: one value near 0% wants a spot
  // just past the edge on its own, and used to send the middle number above its dot, next to the top line's dot (Paul, #614).
  const fits = (from: number) => { let at = -Infinity; for (let r = from; r < want.length; r++) at = Math.max(Math.min(want[r], max), at + gap); return at <= max }
  for (let r = want.findIndex((w, k) => w > y(vals[rank[k]])); r !== -1 && r < want.length - 1 && !fits(r); r++) want[r] = y(vals[rank[r]]) - 10
  // Numbers above their dots stack upward from the lowest of them, so equal or close values never push one down onto
  // its dot (two 35s: both above the shared dot). Numbers below their dots stack downward in spreadLabels.
  const firstBelow = want.findIndex((w, r) => w > y(vals[rank[r]]))
  for (let r = (firstBelow === -1 ? want.length : firstBelow) - 2; r >= 0; r--) want[r] = Math.min(want[r], want[r + 1] - gap)
  // In rank order the wanted heights only go down the chart, so spreading keeps that order; it also keeps every number
  // between the chart's top and bottom.
  const at = spreadLabels(want, gap, min, max)
  const out = new Array<number>(vals.length)
  rank.forEach((i, r) => { out[i] = at[r] })
  return out
}

/** Lines with every point labelled (each month's numbers placed by placeLabels); a month with no data breaks the line. */
export function PointLines({ months, series, marks }: { months: string[]; series: { name: string; vals: (number | null)[]; color: string }[]; marks?: readonly ChartMark[] }) {
  // L leaves room for "100%" (30 wide at 11px) to the left of the plot; at 34 it ran 2 past the chart's left edge.
  // A noted graph starts its plot lower, so a number above 100% or near it stays under the note's dot (top 11, radius 9).
  // B leaves room under 0% for a number below its dot and still above the month names (the audit of 2026-12-03: a 5 sat
  // on "Sep"); the plot keeps its height, so 0% is where it was.
  const shown = drawnMarks(marks, months)
  const W = 960, H = 256, L = 40, R = 16, T = shown.length > 0 ? 40 : 22, B = 44
  // Two numbers' boxes (15 tall at 11px) never touch: 16 between baselines, not 13 (equal values, 2026-12-03).
  const GAP = 16, LOW = H - 25
  // A single month sits in the middle rather than on the left axis.
  const x = (i: number) => (months.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (months.length - 1))
  const y = (v: number) => T + (H - T - B) * (1 - v / 100)
  const g: ReactNode[] = []
  for (let v = 0; v <= 100; v += 25) {
    g.push(<line key={`g${v}`} className={s.gridLine} x1={L} x2={W - R} y1={y(v)} y2={y(v)} />)
    g.push(<text key={`t${v}`} className={s.tMuted} x={L - 6} y={y(v) + 4} fontSize={11} textAnchor="end">{v}%</text>)
  }
  months.forEach((m, i) => g.push(<text key={`m${i}`} className={s.tMuted} x={fitX(x(i), textWidth(monthShort(m), 11), 'middle', W)} y={H - 8} fontSize={11} textAnchor="middle" fontWeight={i === months.length - 1 ? 800 : 400}>{monthShort(m)}</text>))
  series.forEach(({ name, vals, color }) => {
    let run: string[] = []
    const runs: string[][] = []
    vals.forEach((v, i) => { if (v === null) { if (run.length) runs.push(run); run = [] } else run.push(`${x(i)},${y(v)}`) })
    if (run.length) runs.push(run)
    runs.forEach((r, j) => g.push(<polyline key={`${name}l${j}`} points={r.join(' ')} fill="none" stroke={color} strokeWidth={2.5} />))
    vals.forEach((v, i) => {
      if (v !== null) g.push(<circle key={`${name}c${i}`} cx={x(i)} cy={y(v)} r={4} fill={color} stroke="#272727" strokeWidth={2} />)
    })
  })
  // The numbers, after every line, point and note so none is drawn under a line: per month, placed by placeLabels, kept
  // between the top (below a note's dot on a noted month) and the month names, and clear of the scale's labels on the left.
  const nums: ReactNode[] = []
  const boxes: LabelBox[] = []
  months.forEach((m, i) => {
    const here = series.flatMap(({ name, vals, color }) => (vals[i] === null || vals[i] === undefined ? [] : [{ name, color, v: vals[i]! }]))
    const ys = placeLabels(here.map((l) => l.v), y, LOW, shown.some((k) => k.at === m) ? 32 : undefined, GAP)
    // In the line's own colour: once spread, a number can sit away from its point, and the colour says whose it is. An
    // outline in the card colour (the points' own ring, #272727) is painted under it, so a number over a line still reads.
    here.forEach((l, k) => {
      const lx = fitX(x(i), textWidth(String(l.v), 11), 'middle', W, L - 3)
      boxes.push(labelBox(String(l.v), lx, ys[k], 11, 'middle'))
      nums.push(<text key={`${l.name}t${i}`} className={s.tFg} style={{ fill: l.color }} stroke="#272727" strokeWidth={3} paintOrder="stroke" x={lx} y={ys[k]} fontSize={11} fontWeight={700} textAnchor="middle">{l.v}</text>)
    })
  })
  const aria = series.map((sr) => `${sr.name}: ${months.map((m, i) => `${monthShort(m)} ${sr.vals[i] ?? 'no data'}${sr.vals[i] === null ? '' : '%'}`).join(', ')}`).join('; ')
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={aria}>{g}
        <NoteMarks marks={shown} xOf={(at) => x(months.indexOf(at))} top={11} bottom={H - B} avoid={boxes} />
        {nums}
      </svg>
      <Key items={series.map((sr) => ({ name: sr.name, color: sr.color }))} />
    </>
  )
}

/** Industry sentiment over time: a stacked column per day, the peak labelled. */
export function DailyStack({ rows }: { rows: ({ day: string } & Record<K, number>)[] }) {
  const W = 960, H = 240, L = 48, R = 12, T = 24, B = 30
  if (rows.length === 0) return null
  const tot = rows.map((r) => r.pos + r.neu + r.neg)
  const max = Math.max(...tot, 1), step = niceStep((max * 1.1) / 4), top = step * Math.ceil((max * 1.1) / step)
  const slot = (W - L - R) / rows.length, bw = slot * 0.7
  const y = (v: number) => T + (H - T - B) * (1 - v / top)
  const g: ReactNode[] = []
  for (let v = 0; v <= top + 1e-9; v += step) {
    g.push(<line key={`g${v}`} className={s.gridLine} x1={L} x2={W - R} y1={y(v)} y2={y(v)} />)
    g.push(<text key={`t${v}`} className={s.tMuted} x={L - 8} y={y(v) + 4} fontSize={11} textAnchor="end">{short(v)}</text>)
  }
  rows.forEach((r, i) => {
    let base = 0
    const cx = L + slot * i + slot / 2
    KEYS.forEach((k) => {
      g.push(<rect key={`r${i}${k}`} x={cx - bw / 2} y={y(base + r[k])} width={bw} height={Math.max(y(base) - y(base + r[k]), 0)} style={{ fill: SC[k] }} />)
      base += r[k]
    })
  })
  for (const i of dayTicks(rows.length, slot)) {
    const label = dayLabel(rows[i].day)
    g.push(<text key={`x${i}`} className={s.tMuted} x={fitX(L + slot * i + slot / 2, textWidth(label, 11), 'middle', W)} y={H - 8} fontSize={11} textAnchor="middle">{label}</text>)
  }
  const pk = tot.indexOf(Math.max(...tot)), px = L + slot * pk + slot / 2
  const peak = `${fmt(tot[pk])} on ${dayLabel(rows[pk].day)}`
  // As LineChart's: the peak label stays right of the plot's start, clear of the scale labels (Paul, #633).
  g.push(<text key="pk" className={s.tFg} x={fitX(px, textWidth(peak, 12), 'end', W, L + 2)} y={y(tot[pk]) - 8} fontSize={12} fontWeight={800} textAnchor="end">{peak}</text>)
  return <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Results per day by sentiment">{g}</svg>
}

/** Industry sentiment over time as three lines, one per sentiment, as the October deck draws it (plan 2026-11-24, Unit C): the
 *  line view of DailyStack's data. Scaled to the largest single sentiment on any day, not the day's total. */
export function DailyLines({ rows }: { rows: ({ day: string } & Record<K, number>)[] }) {
  const W = 960, H = 240, L = 48, R = 16, T = 24, B = 30
  if (rows.length === 0) return null
  const max = Math.max(1, ...rows.flatMap((r) => KEYS.map((k) => r[k])))
  const step = niceStep((max * 1.15) / 4), top = step * Math.ceil((max * 1.15) / step)
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(rows.length - 1, 1)
  const y = (v: number) => T + (H - T - B) * (1 - v / top)
  const g: ReactNode[] = []
  for (let v = 0; v <= top + 1e-9; v += step) {
    g.push(<line key={`g${v}`} className={s.gridLine} x1={L} x2={W - R} y1={y(v)} y2={y(v)} />)
    g.push(<text key={`t${v}`} className={s.tMuted} x={L - 8} y={y(v) + 4} fontSize={11} textAnchor="end">{short(v)}</text>)
  }
  for (const i of dayTicks(rows.length, (W - L - R) / Math.max(rows.length - 1, 1))) {
    const label = dayLabel(rows[i].day)
    g.push(<text key={`x${i}`} className={s.tMuted} x={fitX(x(i), textWidth(label, 11), 'middle', W)} y={H - 8} fontSize={11} textAnchor="middle">{label}</text>)
  }
  KEYS.forEach((k) => g.push(
    <polyline key={k} points={rows.map((r, i) => `${x(i).toFixed(1)},${y(r[k]).toFixed(1)}`).join(' ')} fill="none" stroke={SC[k]} strokeWidth={2.5} strokeLinejoin="round" />,
  ))
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Results per day by sentiment, as lines">{g}</svg>
      <Key items={SENT_KEY} />
    </>
  )
}

/** The cloud shows the top themes by share, as the mockup's (24 brand, 25 industry in October). */
export const CLOUD_MAX = 25

/** The keyword cloud: the top themes, biggest in the middle, size by the square root of the share. */
export function Cloud({ themes, colorFor }: { themes: { theme: string; share: number; color: string }[]; colorFor: (t: { color: string }, i: number) => string }) {
  if (themes.length === 0) return <p className={s.note}>No themes in this export.</p>
  const sorted = [...themes].sort((a, b) => b.share - a.share).slice(0, CLOUD_MAX)
  const lo = sorted[sorted.length - 1].share, hi = sorted[0].share
  const arr: typeof sorted = []
  sorted.forEach((t, i) => (i % 2 ? arr.push(t) : arr.unshift(t)))
  return (
    <div className={s.cloud} aria-label="Keyword themes">
      {arr.map((t, i) => {
        const size = 13 + 19 * Math.sqrt((t.share - lo) / (hi - lo || 1))
        return <span key={t.theme} style={{ fontSize: `${size.toFixed(1)}px`, color: colorFor(t, i) }} title={`${t.theme}: ${(t.share * 100).toFixed(1)}% of results`}>{t.theme}</span>
      })}
    </div>
  )
}

