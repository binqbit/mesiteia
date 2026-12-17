import {
  finish,
  pendingMeeting,
  type DiscussionState,
  type Meeting,
} from '../assistant/standup'
import {
  prepareDiscussionRequest,
  readDiscussionOrder,
  type DiscussionGuide,
} from '../assistant/meeting-model'
import { claim, type Database, type Mode, type Query } from '../database/store'
import {
  availableForAdmission,
  meter,
  reserve,
  settle,
  standupOwner,
  type Funding,
} from './budget'
import { requestWorkerResponse, WorkerRefusal } from './response'

// Lock in the same order as the scheduler and ordinary commands. Recheck the
// work row after acquiring the space lock. A second consumer may have won.
async function pending(q: Query, id: string) {
  const [job] = await q<{ space: string }>(
    'SELECT space FROM work WHERE id=$1 AND completed IS NULL',
    [id],
  )
  if (!job) return
  // SQL projects one sealed meeting. No private notebooks, task details,
  // call recaps, peer inbox or even the general project brief reach this job.
  const [row] = await q<
    Omit<DiscussionState, 'meetings'> & { meeting: Meeting; position: number }
  >(
    `SELECT (s.data->>'revision')::int AS revision, s.data->'scheduled' AS scheduled,
            s.data->>'check' AS check, item AS meeting, (ordinal - 1)::int AS position
       FROM spaces s, jsonb_array_elements(s.data->'meetings') WITH ORDINALITY AS m(item, ordinal)
      WHERE s.id=$1 AND item->>'id'=$2 FOR UPDATE OF s`,
    [job.space, id],
  )
  const [current] = await q(
    'SELECT id FROM work WHERE id=$1 AND completed IS NULL FOR UPDATE',
    [id],
  )
  if (!current) return
  if (!row) {
    // Reset or retention removed the meeting while the job was queued.
    await q('UPDATE work SET completed=expires WHERE id=$1', [id])
    return
  }
  const { meeting, position, ...state } = row
  return {
    space: job.space,
    s: { ...state, meetings: [meeting] },
    id,
    position,
  }
}

async function complete(
  q: Query,
  job: { space: string; s: DiscussionState; id: string; position: number },
  at: number,
  guide?: DiscussionGuide,
) {
  const made = finish(job.s, job.id, at, guide)
  if (made) {
    await q(
      `UPDATE spaces SET data=jsonb_set(data, ARRAY['meetings',$2::text], $3::jsonb, false) WHERE id=$1`,
      [job.space, job.position, JSON.stringify(job.s.meetings[0])],
    )
  }
  await q('UPDATE work SET completed=$2 WHERE id=$1', [job.id, at])
  return made
}

async function admit(q: Query, id: string, at: number, config: Funding) {
  const job = await pending(q, id)
  if (!job) return false
  const meeting = pendingMeeting(job.s, id, at)
  if (!meeting?.agenda) return complete(q, job, at)

  const charge = { space: job.space, id: 'standup/' + id, owner: standupOwner }
  // The reservation is a permanent idempotency key. The receipt only guards
  // a short in-flight request. Recovery can complete locally after a crash
  // but never repeat a paid request whose delivery is uncertain.
  const [prior] = await q<{ expires: string | null }>(
    `SELECT r.expires FROM spending p LEFT JOIN receipts r
      ON p.space=r.space AND p.id=r.token WHERE p.space=$1 AND p.id=$2`,
    [charge.space, charge.id],
  )
  if (prior) return Number(prior.expires) > at ? false : complete(q, job, at)

  const agenda = meeting.agenda
  if (!agenda.some((a) => a.facts.length)) return complete(q, job, at)
  const request = prepareDiscussionRequest(agenda)
  const available = await availableForAdmission(q, config, standupOwner, at)
  if (available < request.reserve) return complete(q, job, at)
  await reserve(q, charge, at, available, request.reserve)
  const expires = at + 25000
  await claim(q, charge.space, charge.id, expires)
  return {
    charge,
    agenda,
    body: request.body,
    deadline: Math.min(meeting.deadline, expires),
  }
}

export async function runStandup(
  db: Database,
  mode: Mode,
  id: string,
  at: number,
  config: Funding | undefined,
  transport: typeof fetch,
) {
  if (!config?.chat || mode === 'TEST') {
    return db.tx(async (q) => {
      const job = await pending(q, id)
      return job ? complete(q, job, at) : false
    })
  }
  const start = performance.now()
  const currentTime = () => at + Math.floor(performance.now() - start)
  const dispatch = await db.tx((q) => admit(q, id, at, config))
  if (typeof dispatch === 'boolean') return dispatch
  const { charge, agenda, body, deadline } = dispatch
  // Waiting for a spending lock or a slow commit may outlive either grant.
  // No request left the process in that case, so release the hold in full.
  const receipt =
    currentTime() >= deadline
      ? 'rejected'
      : await requestWorkerResponse(config.key, body, transport).catch(
          (err: unknown) =>
            err instanceof WorkerRefusal
              ? ('rejected' as const)
              : ('unknown' as const),
        )
  return db.tx(async (q) => {
    // Meter confirmed usage even if the meeting expired, the owner changed
    // a grant or another consumer completed the standup during recovery.
    if (receipt !== 'unknown') {
      if (receipt !== 'rejected')
        await meter(q, charge, receipt.id, receipt.cost)
      await settle(q, charge)
    }
    const job = await pending(q, id)
    if (!job) return false
    const now = currentTime()
    const guide =
      typeof receipt !== 'string' &&
      JSON.stringify(agenda) ===
        JSON.stringify(pendingMeeting(job.s, id, now)?.agenda)
        ? readDiscussionOrder(receipt, agenda)
        : undefined
    return complete(q, job, now, guide)
  })
}
