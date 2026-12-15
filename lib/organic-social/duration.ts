// lib/organic-social/duration.ts
// The YouTube tiles' duration format (spec docs/superpowers/specs/2026-12-14-youtube-tab-design.md 4.2), the pattern Dash's own
// dashboard prints: under a minute `42.5s` (one decimal, none when whole), then the two largest of days, hours, minutes
// and seconds, whole and unpadded, joined by a colon: `2m:5s`, `5h:12m`, `3d:2h`. Pure, server and browser safe.

const UNITS: [string, number][] = [['d', 86400], ['h', 3600], ['m', 60], ['s', 1]]

/** Seconds in, the outline's text out. A negative or not finite value is printed as it is, never a made-up duration. */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return String(seconds)
  if (seconds < 0) return `${seconds}s`
  const tenths = Math.round(seconds * 10) / 10
  if (seconds < 60) return `${Number.isInteger(tenths) ? tenths : tenths.toFixed(1)}s`
  const whole = Math.floor(seconds)
  const at = UNITS.findIndex(([, size]) => whole >= size)
  const [bigName, bigSize] = UNITS[at]
  const [smallName, smallSize] = UNITS[at + 1]
  return `${Math.floor(whole / bigSize)}${bigName}:${Math.floor((whole % bigSize) / smallSize)}${smallName}`
}
