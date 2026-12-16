import type { Note } from '../common/contract'
import type { VoiceTask } from '../common/tasks'
import type { Database, Query } from '../database/store'
import {
  availableForAdmission,
  meter,
  reserve,
  settle,
  type Allocation,
  type Funding,
} from './budget'
import {
  requestWorkerResponse,
  WorkerRefusal,
  type WorkerResponse,
} from './response'
import {
  copiedPrivateText,
  prepareAnalysis,
  prepareSearch,
  relevantNotes,
  verifiedResult,
} from './task-agent'

type Job = Pick<
  VoiceTask,
  'id' | 'version' | 'kind' | 'brief' | 'query' | 'status'
> & {
  space: string
  payer: string
  notes: Note[]
  note_ids: string[]
}
interface Dispatch {
  job: Pick<Job, 'id' | 'version' | 'kind'>
  allocation: Allocation
  body: string
  noteCount: number
}
type Outcome = Pick<VoiceTask, 'status' | 'error' | 'result' | 'sources'>
const uncertain = {
  status: 'unknown',
  error:
    'Could not confirm completion. The allowance remains reserved. Check with the organizer before trying again.',
} as const

async function findWork(q: Query, now: number) {
  // Never wait behind a private notebook edit. After a crash only planning
  // can resume. An interrupted paid dispatch cannot be repeated safely.
  const [row] = await q<Job>(
    `SELECT t.id,t.version,t.space,t.payer,t.kind,t.brief,t.query,t.status,t.note_ids,
       s.data->'notes'->t.role AS notes
     FROM voice_tasks t JOIN spaces s ON s.id=t.space
     WHERE t.status IN ('accepted','planning') OR (t.status='running' AND t.updated<=$1)
     ORDER BY t.updated,t.id LIMIT 1 FOR UPDATE OF s,t SKIP LOCKED`,
    [now - 30000],
  )
  return row
}

async function finish(
  q: Query,
  job: Pick<Job, 'id' | 'version'>,
  outcome: Outcome,
) {
  await q(
    `UPDATE voice_tasks SET status=$3, updated=GREATEST(updated+1,$4), error=$5, result=$6, sources=$7,
       note_ids=CASE WHEN $3 IN ('waiting','completed') THEN note_ids ELSE '{}' END
     WHERE id=$1 AND version=$2 AND status IN ('accepted','planning','running')`,
    [
      job.id,
      job.version,
      outcome.status,
      Date.now(),
      outcome.error ?? null,
      outcome.result ?? null,
      outcome.sources ? JSON.stringify(outcome.sources) : null,
    ],
  )
}

async function plan(q: Query, job: Job, now: number) {
  const ids =
    job.kind === 'web'
      ? []
      : relevantNotes(job.brief, job.notes).map((n) => n.id)
  const progress =
    job.kind === 'web'
      ? 'Prepared a public search query.'
      : ids.length
        ? 'Selected ' +
          ids.length +
          (ids.length === 1
            ? ' relevant private note.'
            : ' relevant private notes.')
        : 'No matching notes. Using your task description.'
  await q(
    `UPDATE voice_tasks SET status='planning', updated=GREATEST(updated+1,$2), note_ids=$3, progress=$4 WHERE id=$1`,
    [job.id, now, ids, progress],
  )
}

async function dispatch(
  q: Query,
  config: Funding,
  now: number,
): Promise<Dispatch | boolean> {
  const job = await findWork(q, now)
  if (!job) return false
  if (job.status === 'running') {
    await finish(q, job, uncertain)
    return true
  }
  if (
    job.kind === 'web' &&
    (!job.query ||
      copiedPrivateText(
        job.query,
        job.notes.map((note) => note.text),
      ))
  ) {
    await finish(q, job, {
      status: 'waiting',
      error:
        'Please give me a public term without details from your private notes.',
    })
    return true
  }
  if (job.status === 'accepted') {
    await plan(q, job, now)
    return true
  }
  const notes = job.notes.filter((note) => job.note_ids.includes(note.id))
  if (notes.length !== job.note_ids.length) {
    await finish(q, job, {
      status: 'waiting',
      error: 'A source note changed. Please update this task.',
    })
    return true
  }
  const request =
    job.kind === 'web'
      ? prepareSearch(job.query!)
      : prepareAnalysis(job.brief, notes)
  const available = await availableForAdmission(q, config, job.payer, now)
  if (available < request.reserve) {
    await finish(q, job, {
      status: 'failed',
      error:
        'The available allowance cannot cover this task. Update it when funds are available.',
    })
    return true
  }
  const allocation = {
    space: job.space,
    owner: job.payer,
    id: 'task/' + job.id + '/' + job.version,
  }
  await reserve(q, allocation, now, available, request.reserve)
  await q(
    "UPDATE voice_tasks SET status='running', updated=GREATEST(updated+1,$2) WHERE id=$1",
    [job.id, now],
  )
  return {
    job: { id: job.id, version: job.version, kind: job.kind },
    allocation,
    body: request.body,
    noteCount: notes.length,
  }
}

async function complete(
  db: Database,
  work: Dispatch,
  receipt: WorkerResponse | 'rejected' | 'unknown',
) {
  const { job, allocation, noteCount } = work
  await db.tx(async (q) => {
    // Meter even if the caller edited or removed the task while it ran.
    if (receipt === 'unknown') return finish(q, job, uncertain)
    if (receipt === 'rejected') {
      await settle(q, allocation)
      return finish(q, job, {
        status: 'failed',
        error: 'OpenAI declined the request. Check your workspace settings.',
      })
    }
    await meter(q, allocation, receipt.id, receipt.cost)
    await settle(q, allocation)
    await finish(q, job, verifiedResult(receipt, job.kind, noteCount))
  })
}

// Persist both the plan and admission before performing any network operation.
// No transaction spans the call and no work depends on an open voice session.
export async function runNextTask(
  db: Database,
  config: Funding,
  transport: typeof fetch,
  now = Date.now(),
) {
  if (!config.voice) return false
  const work = await db.tx((q) => dispatch(q, config, now))
  if (typeof work === 'boolean') return work
  const receipt = await requestWorkerResponse(
    config.key,
    work.body,
    transport,
  ).catch((e) =>
    e instanceof WorkerRefusal ? ('rejected' as const) : ('unknown' as const),
  )
  await complete(db, work, receipt)
  return true
}

export function startTasks(
  db: Database,
  config: Funding,
  transport: typeof fetch = fetch,
) {
  let stopped = false
  let timer: NodeJS.Timeout | undefined
  async function run() {
    let more = false
    try {
      more = await runNextTask(db, config, transport)
    } catch {
      console.error('Private task worker could not complete this cycle.')
    }
    if (!stopped)
      timer = setTimeout(
        () => {
          active = run()
        },
        more ? 0 : 600,
      )
  }
  let active = run()
  return async () => {
    stopped = true
    clearTimeout(timer)
    await active
  }
}
