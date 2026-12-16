import type { Role } from '../common/contract'
import type { Space } from '../assistant/standup'
import { localDay, shift } from '../assistant/calendar'
import { ownerZone } from '../assistant/scheduling'
import {
  composePeriods,
  condense,
  monthParts,
  type Source,
  type Rollup,
} from '../assistant/periods'
import type { Query } from './store'

export function midnight(day: string, zone: string) {
  // The first millisecond whose local day matches, even when clocks skip 00:00.
  const noon = Date.parse(day + 'T12:00Z')
  let left = noon - 36 * 3600000,
    right = noon + 24 * 3600000
  while (left < right) {
    const mid = Math.floor((left + right) / 2)
    if (localDay(mid, zone) < day) left = mid + 1
    else right = mid
  }
  return right
}
export async function sources(q: Query, space: string, s: Space, role: Role) {
  const rows = await q<{
    id: string
    stamp: string
    kind: Source['kind']
    text: string
  }>(
    `
    SELECT id,created stamp,'chat' kind,summary AS text FROM chat_memories WHERE space=$1 AND role=$2
    UNION ALL SELECT id,created,'call',summary FROM call_summaries WHERE space=$1 AND role=$2 AND status='ready'
    UNION ALL SELECT id,updated,'task',status||' · '||brief||COALESCE(' · '||result,'')
      FROM voice_tasks WHERE space=$1 AND role=$2 AND status<>'cancelled'`,
    [space, role],
  )
  const recaps = new Set(
    rows.filter((row) => row.kind === 'call').map((row) => row.id),
  )
  const notes = s.notes[role]
    .filter((n) => !recaps.has(n.id))
    .map((n) => ({
      id: n.id,
      stamp: Date.parse(n.updatedAt),
      kind: 'note' as const,
      text: n.text,
    }))
  return [...notes, ...rows.map((r) => ({ ...r, stamp: Number(r.stamp) }))]
}

export async function periods(
  q: Query,
  space: string,
  role: Role,
  from?: string,
  until?: string,
) {
  return q<Rollup>(
    `SELECT kind,start_day AS "start",end_day AS "end",total AS count,revision,summary,closed
    FROM memory_periods WHERE space=$1 AND role=$2 AND end_day>=$3 AND start_day<=$4`,
    [space, role, from ?? '', until ?? '9999-12-31'],
  )
}

// Model input can include more detail than the compact local summary.
// Select only the owner's sources for the period under the workspace lock.
export async function evidenceFor(
  q: Query,
  space: string,
  s: Space,
  role: Role,
  period: Rollup,
) {
  const { kind, start, end } = period
  if (kind === 'day') {
    const zone = ownerZone(s, role)
    const entries = (await sources(q, space, s, role))
      .filter((e) => localDay(e.stamp, zone) === start)
      .sort((a, b) => a.stamp - b.stamp || a.id.localeCompare(b.id))
      .map((e) => ({ label: e.kind, text: e.text }))
    return condense(entries, 18000)
  }
  const rows = await periods(q, space, role, start, end)
  const days = rows
    .filter((p) => p.kind === 'day')
    .sort((a, b) => a.start.localeCompare(b.start))
  const parts = kind === 'week' ? days : monthParts(days, rows, start)
  return condense(
    parts.map((p) => ({
      label: p.kind === 'week' ? p.start + ' to ' + p.end : p.start,
      text: p.summary,
    })),
    18000,
  )
}

// Caller holds the workspace lock. The worker also uses this path after downtime.
// Closing a period never replaces its text. Only changes to its sources do.
export async function refresh(
  q: Query,
  space: string,
  s: Space,
  role: Role,
  at: number,
) {
  const [dirty] = await q(
    'SELECT due FROM memory_schedule WHERE space=$1 AND role=$2 AND due<=$3 FOR UPDATE',
    [space, role, at],
  )
  if (!dirty) return
  const zone = ownerZone(s, role),
    today = localDay(at, zone)
  const previous = await periods(q, space, role)
  const current = composePeriods(
    await sources(q, space, s, role),
    zone,
    today,
    previous,
  )
  const map = new Map(previous.map((p) => [p.kind + p.start, p]))
  for (const item of current) {
    const key = item.kind + item.start
    const old = map.get(key)
    map.delete(key)
    if (old?.revision === item.revision && old.closed === item.closed) continue
    await q(
      `INSERT INTO memory_periods(space,role,kind,start_day,end_day,total,revision,summary,closed)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      ON CONFLICT(space,role,kind,start_day) DO UPDATE SET
      total=$6,revision=$7,summary=$8,closed=$9,processed=false,learned='[]'`,
      [
        space,
        role,
        item.kind,
        item.start,
        item.end,
        item.count,
        item.revision,
        item.summary,
        item.closed,
      ],
    )
  }
  for (const item of map.values())
    await q(
      'DELETE FROM memory_periods WHERE space=$1 AND role=$2 AND kind=$3 AND start_day=$4',
      [space, role, item.kind, item.start],
    )
  const active = current
    .filter((x) => !x.closed)
    .map((x) => x.end)
    .sort()
  const due = active[0]
    ? midnight(shift(active[0], 1), zone)
    : Number.MAX_SAFE_INTEGER
  await q('UPDATE memory_schedule SET due=$3 WHERE space=$1 AND role=$2', [
    space,
    role,
    due,
  ])
}
