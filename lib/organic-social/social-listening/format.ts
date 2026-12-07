// lib/organic-social/social-listening/format.ts
// Number text for the Social Listening tab. Pure, safe in server and client components.

/** 12,345 */
export function num(n: number): string {
  return n.toLocaleString('en-US')
}

const UNITS: [number, string][] = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']]

/** 999, 34.5K, 1.0M, 1.2B: for reach, engagement and results, with the exact number beside it. One decimal by
 *  `toFixed`, as the tiles always printed it (so 1,150 stays 1.1K); a value that would print 1000.0 of a unit moves up a
 *  unit instead; billions drop a trailing .0, as Talkwalker writes them (Savannah, 2026-12-01: "1B"). */
export function short(n: number): string {
  for (let i = 0; i < UNITS.length; i++) {
    const [size, letter] = UNITS[i]
    if (!(n >= size)) continue // also skips NaN, which prints as before
    const text = (n / size).toFixed(1)
    if (text === '1000.0' && i > 0) return short(UNITS[i - 1][0])
    return letter === 'B' ? `${text.replace(/\.0$/, '')}B` : `${text}${letter}`
  }
  return Math.round(n).toLocaleString('en-US')
}

/** 61.7% (one decimal, as pct gives it) */
export function pctText(n: number): string {
  return `${n.toFixed(1).replace(/\.0$/, '')}%`
}

/** A percentage points change with its sign: +1.2 pts, -3 pts, 0 pts. */
export function pointsText(n: number): string {
  const size = Math.abs(n).toFixed(1).replace(/\.0$/, '')
  return n > 0 ? `+${size} pts` : n < 0 ? `-${size} pts` : '0 pts'
}

/** A percent change as the tiles show it (whole from 1%, one decimal under), with its sign. */
export function changeText(n: number, round: (x: number) => number): string {
  const shown = round(n)
  const size = Math.abs(shown).toFixed(shown === 0 || Math.abs(shown) >= 1 ? 0 : 1)
  return shown > 0 ? `+${size}%` : shown < 0 ? `-${size}%` : '0%'
}
