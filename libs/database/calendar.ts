import type { Query } from './store'

export async function migrateCalendar(q: Query) {
  await q(
    'ALTER TABLE voice_tasks DROP CONSTRAINT IF EXISTS voice_tasks_role_check',
  )
  await q(`CREATE TABLE chat_memories (
    id uuid PRIMARY KEY, space text NOT NULL REFERENCES spaces(id), role text NOT NULL,
    created bigint NOT NULL, summary text NOT NULL
  )`)
  await q('CREATE INDEX chat_by_day ON chat_memories(space,role,created)')
  await q(`CREATE TABLE memory_periods (
    space text NOT NULL REFERENCES spaces(id), role text NOT NULL,
    kind text NOT NULL, start_day text NOT NULL, end_day text NOT NULL,
    total int NOT NULL, revision text NOT NULL, summary text NOT NULL,
    closed boolean NOT NULL, processed boolean NOT NULL DEFAULT false,
    learned jsonb NOT NULL DEFAULT '[]', PRIMARY KEY(space,role,kind,start_day)
  )`)
  await q(`CREATE TABLE memory_schedule(
    space text NOT NULL REFERENCES spaces(id),role text NOT NULL,
    due bigint NOT NULL DEFAULT 0, PRIMARY KEY(space,role)
  )`)
  await q('CREATE INDEX memory_due ON memory_schedule(due)')
  // Any source change schedules a rebuild. A read in the same transaction
  // refreshes the owner before returning a summary or constructing a prompt.
  await q(`CREATE FUNCTION mark_owner() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    INSERT INTO memory_schedule(space,role) VALUES (COALESCE(NEW.space,OLD.space),COALESCE(NEW.role,OLD.role))
    ON CONFLICT(space,role) DO UPDATE SET due=0;
    RETURN NULL;
  END $$`)
  for (const table of ['call_summaries', 'voice_tasks', 'chat_memories']) {
    await q(`CREATE TRIGGER refresh_owner AFTER INSERT OR UPDATE OR DELETE ON ${table}
      FOR EACH ROW EXECUTE FUNCTION mark_owner()`)
  }
  await q(`CREATE FUNCTION mark_notes() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    INSERT INTO memory_schedule(space,role)
    SELECT NEW.id, key FROM jsonb_each(NEW.data->'notes')
      WHERE OLD.data->'notes'->key IS DISTINCT FROM value OR
        OLD.data->'activity'->'members'->key->'zone' IS DISTINCT FROM NEW.data->'activity'->'members'->key->'zone'
    ON CONFLICT(space,role) DO UPDATE SET due=0;
    RETURN NULL;
  END $$`)
  await q(`CREATE TRIGGER refresh_notes AFTER INSERT OR UPDATE ON spaces
    FOR EACH ROW EXECUTE FUNCTION mark_notes()`)
  await q(`INSERT INTO memory_schedule(space,role)
    SELECT id,jsonb_object_keys(data->'notes') FROM spaces`)
}
