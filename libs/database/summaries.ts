import type { Query } from './store'
import type { Conversation, ConversationPreview } from '../common/archive'
import type { Role } from '../common/contract'
import { Refusal } from '../assistant/workspace'

export async function migrateSummaries(q: Query) {
  await q(`CREATE TABLE call_summaries (
    id uuid PRIMARY KEY, space text NOT NULL REFERENCES spaces(id), role text NOT NULL,
    created bigint NOT NULL, title text, summary text, continuity text,
    status text NOT NULL CHECK(status IN ('summarizing','ready','failed'))
  )`)
  await q(
    'CREATE INDEX call_history ON call_summaries(space,role,created DESC,id DESC)',
  )
}

type Row = {
  id: string
  title: string | null
  created: string | number
  status: ConversationPreview['status']
}

function preview(row: Row): ConversationPreview {
  // A crashed process cannot retry without a transcript. Never keep a
  // permanent spinner or reconstruct private speech from other sources.
  const stale =
    row.status === 'summarizing' && Date.now() - Number(row.created) > 60000
  return {
    id: row.id,
    title: row.title || 'Voice call',
    updatedAt: new Date(Number(row.created)).toISOString(),
    status: stale ? 'failed' : row.status,
  }
}

export async function history(
  q: Query,
  space: string,
  role: Role,
  before?: string,
) {
  const rows = await q<Row>(
    `SELECT id,title,created,status FROM call_summaries
    WHERE space=$1 AND role=$2 AND ($3::uuid IS NULL OR (created,id) <
      (SELECT created,id FROM call_summaries WHERE space=$1 AND role=$2 AND id=$3))
    ORDER BY created DESC,id DESC LIMIT 20`,
    [space, role, before ?? null],
  )
  return rows.map(preview)
}

export async function conversation(
  q: Query,
  space: string,
  role: Role,
  id: string,
): Promise<Conversation> {
  const [row] = await q<Row & { summary: string | null }>(
    'SELECT id,title,created,status,summary FROM call_summaries WHERE space=$1 AND role=$2 AND id=$3',
    [space, role, id],
  )
  if (!row) throw new Refusal('This summary is no longer available.')
  return { ...preview(row), summary: row.summary ?? undefined }
}

export async function recentContext(q: Query, space: string, role: Role) {
  const rows = await q<{ title: string; created: string; continuity: string }>(
    `SELECT title,created,continuity FROM call_summaries
    WHERE space=$1 AND role=$2 AND status='ready' ORDER BY created DESC,id DESC LIMIT 2`,
    [space, role],
  )
  return rows.map((row) => ({
    topic: row.title,
    at: new Date(Number(row.created)).toISOString(),
    context: row.continuity,
  }))
}

export async function recallSummaries(
  q: Query,
  space: string,
  role: Role,
  query?: string,
) {
  const result = await q<{ title: string; created: string; summary: string }>(
    `SELECT title,created,summary FROM call_summaries
    WHERE space=$1 AND role=$2 AND status='ready' AND strpos(lower(title||' '||summary),lower($3))>0
    ORDER BY created DESC,id DESC LIMIT 2`,
    [space, role, query ?? ''],
  )
  return result.map(({ title, created, summary }) => {
    const from = Math.max(
      0,
      summary.toLowerCase().indexOf(query?.toLowerCase() ?? '') - 380,
    )
    return {
      title,
      at: new Date(Number(created)).toISOString(),
      excerpt: summary.slice(from, from + 1550),
    }
  })
}
