// RFC 4180 CSV for the staff downloads. A cell that starts with = + - @ tab or CR gets a leading apostrophe so a
// spreadsheet never runs it as a formula, except a plain number (numbers are raw, a negative one starts with a minus).
const PLAIN_NUMBER = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/

export function csvCell(v: string | null | undefined): string {
  if (v === null || v === undefined) return ''
  const safe = /^[=+\-@\t\r]/.test(v) && !PLAIN_NUMBER.test(v) ? `'${v}` : v
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export function toCsv(header: string[], rows: (string | null)[][]): string {
  return `${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`
}
