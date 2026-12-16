// Calendar arithmetic uses date labels, independent of 23- or 25-hour local days.
export type Interval = 'day' | 'week' | 'month'
const clocks = new Map<string, Intl.DateTimeFormat>()
function clock(timeZone: string) {
  let format = clocks.get(timeZone)
  if (!format) {
    format = new Intl.DateTimeFormat('sv-SE', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    clocks.set(timeZone, format)
  }
  return format
}
export function localDay(at: number, zone: string) {
  return clock(zone).format(at).slice(0, 10)
}
export function shift(day: string, days: number) {
  const date = new Date(day + 'T12:00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
export function range(day: string, kind: Interval) {
  if (kind === 'day') return { start: day, end: day }
  if (kind === 'week') {
    const start = shift(day, -((new Date(day).getUTCDay() + 6) % 7))
    return { start, end: shift(start, 6) }
  }
  const start = day.slice(0, 7) + '-01'
  const next = shift(start, 32).slice(0, 7) + '-01'
  return { start, end: shift(next, -1) }
}

export function nextMorning(at: number, zone: string) {
  // Convert the target wall time twice so a clock change overnight is absorbed.
  const local = clock(zone).format(at)
  const day = shift(local.slice(0, 10), local.slice(-5) >= '09:00' ? 1 : 0)
  const target = Date.parse(day + 'T09:00:00Z')
  let instant = target
  for (let i = 0; i < 3; i++) {
    const projected = Date.parse(
      clock(zone).format(instant).replace(' ', 'T') + ':00Z',
    )
    if (projected === target) return instant
    instant += target - projected
  }
  throw Error('Could not resolve the scheduled local time.')
}

export const projectZone = process.env.MESITEIA_TIME_ZONE || 'UTC'
clock(projectZone)
