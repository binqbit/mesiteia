import { randomUUID } from 'node:crypto'
import { Refusal } from '../assistant/workspace'
import type { Role } from '../common/contract'
import type { TaskChange, VoiceTask } from '../common/tasks'
import { claim, type Query } from '../database/store'

const fields =
  'id,version,kind,brief,query,status,created,updated,progress,result,error,sources'
type Row = Pick<VoiceTask, 'id' | 'version' | 'kind' | 'brief' | 'status'> & {
  created: string | number
  updated: string | number
  query: string | null
  progress: string | null
  result: string | null
  error: string | null
  sources: VoiceTask['sources'] | null
}

function present({
  created,
  updated,
  query,
  progress,
  result,
  error,
  sources,
  ...task
}: Row): VoiceTask {
  return {
    ...task,
    createdAt: new Date(Number(created)).toISOString(),
    updatedAt: new Date(Number(updated)).toISOString(),
    ...(query && { query }),
    ...(progress && { progress }),
    ...(result && { result }),
    ...(error && { error }),
    ...(sources && { sources }),
  }
}

export async function listTasks(
  q: Query,
  space: string,
  role: Role,
): Promise<VoiceTask[]> {
  const rows = await q<Row>(
    `SELECT ${fields} FROM voice_tasks WHERE space=$1 AND role=$2 ORDER BY updated DESC, id`,
    [space, role],
  )
  return rows.map(present)
}

function checkBrief(
  kind: VoiceTask['kind'],
  change: Exclude<TaskChange, { action: 'cancel' }>,
) {
  const brief = change.brief.trim()
  if (!brief || brief.length > 600 || brief.includes('\0'))
    throw new Refusal('Please summarize this task in up to 600 characters.')
  if (kind === 'analysis') {
    if (change.query !== undefined)
      throw new Refusal('This task cannot search the web.')
    return { brief }
  }
  const query = change.query?.trim()
  if (
    !query ||
    query.length > 180 ||
    /[\r\n\0@]|:\/\/|\b[A-Z][A-Z\d]{1,9}-\d+\b|\bsk-[\w-]+/iu.test(query)
  )
    throw new Refusal(
      'Provide a short public search without accounts, issue keys or private links.',
    )
  return { brief, query }
}

function checkCapacity(tasks: VoiceTask[], replacing?: string) {
  if (!replacing && tasks.length >= 20)
    throw new Refusal('Remove an old private task before starting another.')
  const active = tasks.filter(
    (t) =>
      t.id !== replacing &&
      ['accepted', 'planning', 'running'].includes(t.status),
  )
  if (active.length >= 3)
    throw new Refusal(
      'Three tasks are already in progress. Wait for one or cancel it.',
    )
}

// The enclosing transaction locks the workspace. Only the verified caller
// selects the billing principal. A voice tool cannot change its own identity.
export async function changeTask(
  q: Query,
  space: string,
  role: Role,
  owner: string,
  operationId: string,
  change: TaskChange,
): Promise<VoiceTask> {
  const [repeat] = await q<Row>(
    `SELECT ${fields} FROM voice_tasks
     WHERE space=$1 AND role=$2 AND (origin=$3 OR operation=$3)`,
    [space, role, operationId],
  )
  if (repeat) return present(repeat)
  const at = Date.now()
  if (
    !(await claim(q, space, 'task/' + role + '/' + operationId, at + 86400000))
  )
    throw new Refusal('That task request has already been processed.')
  const tasks = await listTasks(q, space, role)
  if (change.action === 'accept') {
    checkCapacity(tasks)
    const { brief, query } = checkBrief(change.kind, change)
    const [created] = await q<Row>(
      `INSERT INTO voice_tasks(id,space,role,payer,origin,operation,kind,brief,query,status,created,updated)
       VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$8,'accepted',$9,$9) RETURNING ${fields}`,
      [
        randomUUID(),
        space,
        role,
        owner,
        operationId,
        change.kind,
        brief,
        query ?? null,
        at,
      ],
    )
    return present(created)
  }
  const current = tasks.find(
    (t) => t.id === change.id && t.version === change.version,
  )
  if (!current || current.status === 'cancelled')
    throw new Refusal(
      'Check the latest version of this task before changing it.',
    )
  const cancel = change.action === 'cancel'
  if (
    cancel &&
    !['accepted', 'planning', 'running', 'waiting'].includes(current.status)
  )
    throw new Refusal('This task is no longer active.')
  if (!cancel) checkCapacity(tasks, current.id)
  const { brief, query } = cancel ? current : checkBrief(current.kind, change)
  const [next] = await q<Row>(
    `UPDATE voice_tasks SET version=version+1, operation=$6, updated=GREATEST(updated+1,$7),
       status=$8, brief=$9, query=$10, note_ids='{}', progress=NULL, result=NULL, sources=NULL, error=NULL
     WHERE space=$1 AND role=$2 AND payer=$3 AND id=$4 AND version=$5
       AND ($8 <> 'cancelled' OR status IN ('accepted','planning','running','waiting'))
     RETURNING ${fields}`,
    [
      space,
      role,
      owner,
      current.id,
      current.version,
      operationId,
      at,
      cancel ? 'cancelled' : 'accepted',
      brief,
      query ?? null,
    ],
  )
  if (!next) throw new Refusal('This task changed. Check its current state.')
  return present(next)
}

export async function forgetTask(
  q: Query,
  space: string,
  role: Role,
  id: string,
  version: number,
) {
  const deleted = await q(
    'DELETE FROM voice_tasks WHERE space=$1 AND role=$2 AND id=$3 AND version=$4 RETURNING id',
    [space, role, id, version],
  )
  if (!deleted.length)
    throw new Refusal('This task changed. Check its current state.')
}

export async function clearTasks(q: Query, space: string) {
  await q('DELETE FROM voice_tasks WHERE space=$1', [space])
}
