import type { Space } from '../assistant/standup'
import type { Query } from './store'

export async function migrateTasks(q: Query) {
  await q(`CREATE TABLE voice_tasks (
    id uuid PRIMARY KEY,
    space text NOT NULL REFERENCES spaces(id),
    role text NOT NULL CHECK(role IN ('maya','sam')),
    payer text NOT NULL,
    origin text NOT NULL,
    operation text NOT NULL,
    version int NOT NULL DEFAULT 1,
    kind text NOT NULL CHECK(kind IN ('analysis','web')),
    brief text NOT NULL,
    query text,
    status text NOT NULL CHECK(status IN (
      'accepted','planning','running','waiting','completed','failed','cancelled','unknown'
    )),
    created bigint NOT NULL,
    updated bigint NOT NULL,
    note_ids text[] NOT NULL DEFAULT '{}',
    progress text,
    result text,
    sources jsonb,
    error text,
    UNIQUE(space,role,origin)
  )`)
  await q('CREATE INDEX owner_tasks ON voice_tasks(space,role,updated DESC)')
  await q(`CREATE INDEX active_tasks ON voice_tasks(updated)
    WHERE status IN ('accepted','planning','running')`)
}

// Note IDs are immutable revisions. Removing or replacing a source destroys
// its derivatives in the same transaction and fences any late provider reply.
export async function invalidateTaskSources(q: Query, space: string, s: Space) {
  await q(
    `UPDATE voice_tasks SET status='waiting', version=version+1,
       progress=NULL, result=NULL, sources=NULL, note_ids='{}',
       updated=GREATEST(updated+1,$2),
       error='A source note changed. Please update this task.'
     WHERE space=$1 AND cardinality(note_ids)>0
       AND NOT (note_ids <@ ARRAY(SELECT jsonb_array_elements_text($3::jsonb->role)))`,
    [
      space,
      Date.now(),
      JSON.stringify(
        Object.fromEntries(
          Object.entries(s.notes).map(([role, notes]) => [
            role,
            notes.map((n) => n.id),
          ]),
        ),
      ),
    ],
  )
}
