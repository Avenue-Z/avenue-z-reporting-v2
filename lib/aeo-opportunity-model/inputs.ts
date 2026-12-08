export function parseLift(raw: string): number | null {
  const value = raw.trim()
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return null
  const lift = Number(value)
  return lift <= 100 ? lift : null
}

/** Blank is an omitted assumption. Undefined is an invalid entry. */
export function parseMoney(raw: string): number | null | undefined {
  const value = raw.trim()
  if (!value) return null
  if (!/^\$?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return undefined
  const amount = Number(value.replace(/[$,]/g, ''))
  return Number.isSafeInteger(Math.round(amount * 100)) ? amount : undefined
}
