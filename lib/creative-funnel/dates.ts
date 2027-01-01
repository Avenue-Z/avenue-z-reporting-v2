const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function plainDate(date: string, includeYear: boolean) {
  const [year, month, day] = date.split('-')
  return `${months[Number(month) - 1]} ${Number(day)}${includeYear ? `, ${year}` : ''}`
}

export function rangeLine(since: string, until: string): string {
  const acrossYears = since.slice(0, 4) !== until.slice(0, 4)
  return `${plainDate(since, acrossYears)} to ${plainDate(until, true)}`
}

const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
})

export function easternDay(instant: Date) {
  const parts = Object.fromEntries(eastern.formatToParts(instant).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

const easternHour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' })

const beforeEight = (now: Date) => Number(easternHour.format(now)) < 8

/** The newest refresh that should be in by now: today's from 8 AM Eastern, and yesterday's before that. */
export function dueRefresh(now: Date) {
  const today = easternDay(now)
  return beforeEight(now)
    ? { day: new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10), whose: "Yesterday's" }
    : { day: today, whose: "Today's" }
}

export function pulledLine(pulledAt: Date, now: Date, refreshEnabled = false): { text: string; old: boolean } {
  const day = easternDay(pulledAt)
  // Compare the two calendar dates at UTC midnight so a clock change cannot add or subtract an hour.
  const days = (Date.parse(easternDay(now)) - Date.parse(day)) / 86_400_000
  const maxAge = refreshEnabled ? (beforeEight(now) ? 1 : 0) : 7
  return { text: `Pulled ${plainDate(day, true)}.`, old: days > maxAge }
}
