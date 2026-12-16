import { createHash } from 'node:crypto'
import { type Interval, range, localDay } from './calendar'
import type { Period } from '../common/context'

export type Source = {
  id: string
  stamp: number
  kind: 'chat' | 'note' | 'call' | 'task'
  text: string
}

export interface Rollup extends Period {
  kind: Interval
  revision: string
}

export const purposes = {
  day: 'Reconstruct this day in order. Include what changed, decisions and their reasons, assignments, open questions, corrections, blockers and explicit communication preferences. Separate suggestions from agreements. End with tentative priorities for the next workday and questions worth clarifying before standup, only where supported. These are private reminders, never messages to the team.',
  week: 'Compare the daily summaries in this Monday to Sunday week. Preserve progress, repeated blockers and decisions that changed. Carry unanswered questions forward. Do not repeat each day.',
  month:
    'Synthesize only the dates in this calendar month. Emphasize continuing responsibilities, milestones, choices, enduring preferences and unresolved dependencies. Preserve dates and uncertainty.',
}

// Prefer recent information if the display budget runs out. Distribute space
// across contributions so a long call never crowds out a later correction.
export function condense(
  entries: { label: string; text: string }[],
  limit: number,
) {
  const seen = new Set<string>()
  const lines = []
  for (const entry of entries.slice().reverse()) {
    const text = entry.text.replace(/\s+/g, ' ').trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    lines.push({ ...entry, text })
  }
  const latest = lines.slice(0, Math.floor(limit / 120))
  let available = limit
  const output: string[] = []
  for (const [index, entry] of latest.entries()) {
    const length = Math.floor(available / (latest.length - index))
    const line = entry.label + ' · ' + entry.text
    const clipped =
      line.length > length ? line.slice(0, length - 2) + '…' : line
    available -= clipped.length + 1
    output.push(clipped)
  }
  if (lines.length > latest.length)
    output.push(
      'Earlier entries are condensed. Review their sources for detail.',
    )
  return output.reverse().join('\n')
}

function summarize(
  kind: Interval,
  start: string,
  today: string,
  entries: { id: string; label: string; text: string; count: number }[],
): Rollup {
  const bounds = range(start, kind)
  return {
    kind,
    ...bounds,
    closed: bounds.end < today,
    revision: createHash('sha256')
      .update(JSON.stringify(entries))
      .digest('hex'),
    count: entries.reduce((n, item) => n + item.count, 0),
    summary: condense(
      entries,
      kind === 'day' ? 4000 : kind === 'week' ? 3000 : 3800,
    ),
  }
}

export function composePeriods(
  sources: Source[],
  zone: string,
  today: string,
  existing: Rollup[] = [],
) {
  const ordered = sources
    .slice()
    .sort((a, b) => a.stamp - b.stamp || a.id.localeCompare(b.id))
  const days = new Map<string, Source[]>()
  const previous = new Map(existing.map((p) => [p.kind + p.start, p]))
  for (const item of ordered) {
    const key = localDay(item.stamp, zone)
    const day = days.get(key) ?? []
    day.push(item)
    days.set(key, day)
  }
  function retain(period: Rollup) {
    const old = previous.get(period.kind + period.start)
    if (old?.revision === period.revision) period.summary = old.summary
    return period
  }
  const daily = Array.from(days, ([day, items]) =>
    retain(
      summarize(
        'day',
        day,
        today,
        items.map((item) => ({
          id: item.id,
          label: {
            call: 'Call',
            chat: 'Chat',
            task: 'Assignment',
            note: 'Note',
          }[item.kind],
          text: item.text,
          count: 1,
        })),
      ),
    ),
  )
  const result = daily.slice()
  for (const kind of ['week', 'month'] as const) {
    const groups = new Map<string, Rollup[]>()
    for (const d of daily) {
      const { start } = range(d.start, kind)
      const members = groups.get(start) ?? []
      members.push(d)
      groups.set(start, members)
    }
    for (const [start, days] of groups) {
      const parts = kind === 'week' ? days : monthParts(days, result, start)
      result.push(
        retain(
          summarize(
            kind,
            start,
            today,
            parts.map((d) => ({
              id: d.revision,
              label: d.kind === 'week' ? d.start + ' to ' + d.end : d.start,
              text: d.summary,
              count: d.count,
            })),
          ),
        ),
      )
    }
  }
  return result
}

// Use a finalized week once, keeping individual days for a partial week or
// a week on the month boundary. December never imports a January entry.
export function monthParts(days: Rollup[], periods: Rollup[], start: string) {
  const { end } = range(start, 'month')
  const weeks = new Map(
    periods
      .filter(
        (p) =>
          p.kind === 'week' && p.closed && p.start >= start && p.end <= end,
      )
      .map((p) => [p.start, p]),
  )
  return [
    ...new Set(days.map((d) => weeks.get(range(d.start, 'week').start) ?? d)),
  ]
}

export function selectPeriod(
  periods: Rollup[],
  day: string,
  kind: Interval,
  today: string,
): Period {
  const bounds = range(day, kind)
  const found = periods.find((x) => x.kind === kind && x.start === bounds.start)
  return {
    ...bounds,
    closed: bounds.end < today,
    count: found?.count ?? 0,
    summary: found?.summary ?? '',
  }
}
