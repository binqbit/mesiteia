import type { Role } from '../common/contract'
import type { Space, Viewer } from './standup'
import { localDay, projectZone } from './calendar'

type Member = {
  zone?: string
  last?: number
  hours?: number[]
  payer?: string
}
export type Activity = {
  members: Partial<Record<Role, Member>>
  started?: number
  lastRun?: number
  latest?: number
}
const hour = 3600000,
  step = hour / 2,
  day = hour * 24
const clocks = new Map<string, Intl.DateTimeFormat>()
function localHour(stamp: number, zone: string) {
  let clock = clocks.get(zone)
  if (!clock) {
    clock = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hourCycle: 'h23',
      timeZone: zone,
    })
    clocks.set(zone, clock)
  }
  return Number(clock.format(stamp))
}

export function roles(s: Space) {
  return Object.keys(s.notes) as Role[]
}
export function ownerZone(s: Space, role: Role) {
  return s.activity?.members[role]?.zone ?? s.timeZone ?? projectZone
}
export function roster(s: Space, names: Viewer['names']) {
  let added = false
  for (const role of Object.keys(names) as Role[]) {
    if (s.notes[role]) continue
    s.notes[role] = []
    s.scheduled[role] = true
    added = true
  }
  return added
}

function quietest(s: Space, start: number, latest: number) {
  const members = roles(s)
  let choice = start,
    best = Infinity
  for (let t = start; t <= latest; t += step) {
    let score = 0
    for (const role of members) {
      const h = localHour(t, ownerZone(s, role))
      const traffic = s.activity?.members[role]?.hours ?? []
      const peak = Math.max(1, ...traffic)
      const observed = traffic[h] ?? 0
      score +=
        (h >= 8 && h < 19 ? 4 : h >= 23 || h < 6 ? 0 : 1) +
        (6 * observed) / peak
    }
    if (score < best) {
      choice = t
      best = score
    }
  }
  return choice
}

function plan(s: Space, at: number) {
  const activity = s.activity
  if (roles(s).some((r) => !s.scheduled[r])) {
    delete s.nextRun
    if (activity) delete activity.latest
    return
  }
  if (activity?.started === undefined) return
  // A settings refresh cannot move a due job ahead of the worker, or
  // restart the waiting period when a teammate changes time zones.
  if (s.nextRun !== undefined && s.nextRun <= at) return
  // Allow a full day of work before the first run. Keep subsequent runs
  // roughly a day apart, including when activity spans the entire globe.
  const previous = activity.lastRun
  const start = Math.max(
    at + step,
    previous !== undefined ? previous + 20 * hour : activity.started + day,
  )
  const earliest = Math.min(
    s.nextRun ?? Infinity,
    Math.ceil(start / step) * step,
  )
  if (s.nextRun === undefined)
    activity.latest = earliest + (previous !== undefined ? 8 : 18) * hour
  else activity.latest ??= s.nextRun
  s.nextRun = quietest(s, earliest, activity.latest)
}

export function observe(
  s: Space,
  role: Role,
  at: number,
  payer: string,
  event: 'activity' | 'zone' | 'schedule',
  zone?: string,
) {
  const activity = (s.activity ??= { members: {} })
  const person = (activity.members[role] ??= {})
  person.payer = payer
  const changedZone = zone !== undefined && person.zone !== zone
  if (changedZone) person.zone = zone
  if (event === 'activity') {
    activity.started ??= at
    if (person.last === undefined || at - person.last >= 5 * 60000) {
      const h = localHour(at, ownerZone(s, role))
      const hours = (person.hours ??= Array(24).fill(0))
      if (
        person.last !== undefined &&
        localDay(at, ownerZone(s, role)) !==
          localDay(person.last, ownerZone(s, role))
      ) {
        for (let i = 0; i < 24; i++) hours[i] *= 0.85
      }
      hours[h]++
    }
    person.last = at
  }
  if (s.nextRun === undefined || changedZone || event === 'schedule')
    plan(s, at)
}

export function shouldMeet(s: Space, now: number) {
  if (roles(s).some((r) => !s.scheduled[r])) {
    delete s.nextRun
    if (s.activity) delete s.activity.latest
    return false
  }
  if (s.nextRun === undefined || now < s.nextRun) return false
  const activity = (s.activity ??= { members: {}, started: now - day })
  const latest = activity.latest ?? now
  if (
    now + step <= latest &&
    Object.values(activity.members).some(
      (p) => p?.last !== undefined && now - p.last < step,
    )
  ) {
    s.nextRun = quietest(s, now + step, latest)
    return false
  }
  activity.started ??= now - day
  activity.lastRun = now
  delete s.nextRun
  plan(s, now)
  return true
}
