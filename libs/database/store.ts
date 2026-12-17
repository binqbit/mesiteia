import { migratePersonal, syncPersonal } from './personal'
import { migrateCalendar } from './calendar'
import { migrateSummaries } from './summaries'
import { readFileSync } from 'node:fs'
import { DataSource } from 'typeorm'
import { invalidateTaskSources, migrateTasks } from './tasks'
import { PGlite } from '@electric-sql/pglite'
import type { State } from '../common/contract'
import { invalidate, newSpace, type Space } from '../assistant/standup'

export type Mode = State['mode']
export function mode(): Mode {
  const m = process.env.MODE ?? 'DEMO'
  if (m === 'DEMO' || m === 'LIVE' || m === 'TEST') return m
  throw Error('Unknown MODE')
}

export type Query = <R extends object = Record<string, unknown>>(
  sql: string,
  params?: unknown[],
) => Promise<R[]>
export interface Database {
  tx<T>(fn: (query: Query) => Promise<T>): Promise<T>
  close(): Promise<void>
}
export async function openDatabase(embedded?: string): Promise<Database> {
  if (embedded) {
    if (mode() === 'LIVE') throw Error('LIVE requires PostgreSQL')
    const client = new PGlite(embedded, { relaxedDurability: false })
    await client.waitReady
    return {
      tx: (fn) =>
        client.transaction((t) =>
          fn(
            async <R extends object>(sql: string, params?: unknown[]) =>
              (await t.query<R>(sql, params)).rows,
          ),
        ),
      close: () => client.close(),
    }
  }
  const e = process.env
  if (!e.DATABASE_URL && !e.PGHOST)
    throw Error('Missing database. Use npm run demo for embedded PostgreSQL.')
  const data = new DataSource({
    type: 'postgres',
    synchronize: false,
    logging: false,
    ...(e.DATABASE_URL
      ? { url: e.DATABASE_URL }
      : {
          host: e.PGHOST,
          port: Number(e.PGPORT ?? 5432),
          database: e.PGDATABASE,
          username: e.PGUSER,
          password: e.PGPASSWORD_FILE
            ? readFileSync(e.PGPASSWORD_FILE, 'utf8').trim()
            : e.PGPASSWORD,
        }),
  })
  await data.initialize()
  return {
    tx: (fn) =>
      data.transaction((manager) => {
        const runner = manager.queryRunner
        if (!runner)
          throw Error('A transaction requires an active query runner')
        return fn(
          async (sql, params) =>
            (await runner.query(sql, params, true)).records,
        )
      }),
    close: () => data.destroy(),
  }
}

// TypeORM's manager and the in-process PostgreSQL engine run exactly the same migrations.
export async function migrate(db: Database, m: Mode) {
  await db.tx(async (q) => {
    await q('SELECT pg_advisory_xact_lock(7500123)')
    await q(
      'CREATE TABLE IF NOT EXISTS installation (id int PRIMARY KEY CHECK(id=1), mode text NOT NULL, version int NOT NULL)',
    )
    await q('INSERT INTO installation VALUES(1,$1,0) ON CONFLICT DO NOTHING', [
      m,
    ])
    const [row] = await q<{ mode: Mode; version: number }>(
      'SELECT mode,version FROM installation',
    )
    if (row.mode !== m || row.version > 7)
      throw Error('Incompatible database. Check MODE and storage volume.')
    if (row.version === 0) {
      await q(
        'CREATE TABLE spaces (id text PRIMARY KEY, data jsonb NOT NULL, due bigint)',
      )
      await q(
        'CREATE TABLE receipts (space text NOT NULL, token text NOT NULL, expires bigint NOT NULL, PRIMARY KEY(space,token))',
      )
      await q('CREATE INDEX receipt_expiry ON receipts(expires)')
      await q(
        'CREATE TABLE work (id uuid PRIMARY KEY, space text REFERENCES spaces(id), available bigint NOT NULL, lease uuid, completed bigint)',
      )
      await q('CREATE INDEX pending ON work(available) WHERE completed IS NULL')
      await q(
        'CREATE TABLE heartbeat (id int PRIMARY KEY, seen bigint NOT NULL)',
      )
      await q(
        'CREATE TABLE spending (space text NOT NULL, id text NOT NULL, owner text NOT NULL, day int NOT NULL, reserved bigint NOT NULL, cost bigint NOT NULL DEFAULT 0, PRIMARY KEY(space,id))',
      )
      await q(
        'CREATE TABLE usage_events (space text NOT NULL, id text NOT NULL, response text NOT NULL, cost bigint NOT NULL, PRIMARY KEY(space,id,response))',
      )
      await q('UPDATE installation SET version=1')
    }
    if (row.version < 2) {
      await q('ALTER TABLE work ADD COLUMN expires bigint')
      await q(`UPDATE work SET expires=COALESCE(
        (SELECT (m->>'deadline')::bigint FROM spaces s, jsonb_array_elements(s.data->'meetings') m
          WHERE s.id=work.space AND m->>'id'=work.id::text LIMIT 1),0)`)
      await q('ALTER TABLE work ALTER COLUMN expires SET NOT NULL')
      await q('UPDATE installation SET version=2')
    }
    if (row.version < 3) {
      await migrateTasks(q)
      await q('UPDATE installation SET version=3')
    }
    if (row.version < 4) {
      await migrateSummaries(q)
      await q('UPDATE installation SET version=4')
    }
    if (row.version < 5) {
      await migrateCalendar(q)
      await q('UPDATE installation SET version=5')
    }
    if (row.version < 6) {
      // Old automatic grants may predate recognition of an explicit veto.
      // Retire them, preserve deliberate manual grants and all private notes.
      let after = ''
      for (;;) {
        const rows = await q<{ id: string; data: Space }>(
          'SELECT id,data FROM spaces WHERE id>$1 ORDER BY id LIMIT 20 FOR UPDATE',
          [after],
        )
        if (!rows.length) break
        for (const { id, data } of rows) {
          for (const note of Object.values(data.notes).flat()) {
            if (!note.automatic) continue
            delete note.sharedUntil
            delete note.automatic
          }
          invalidate(data)
          await q('UPDATE spaces SET data=$2 WHERE id=$1', [
            id,
            JSON.stringify(data),
          ])
          after = id
        }
      }
      await q('UPDATE installation SET version=6')
    }
    if (row.version < 7) {
      await migratePersonal(q)
      await q('UPDATE installation SET version=7')
    }
  })
}
export async function validate(db: Database, m: Mode) {
  await db.tx(async (q) => {
    const [row] = await q('SELECT mode,version FROM installation')
    if (row?.mode !== m || row.version !== 7)
      throw Error('Run migrations using the configured MODE first.')
  })
}
export async function lockSpace(
  q: Query,
  id: string,
  m: Mode,
  at: number,
): Promise<Space> {
  const get = async () =>
    (
      await q<{ data: Space }>(
        'SELECT data FROM spaces WHERE id=$1 FOR UPDATE',
        [id],
      )
    )[0]?.data
  const existing = await get()
  if (existing) return existing
  await q('INSERT INTO spaces(id,data) VALUES ($1,$2) ON CONFLICT DO NOTHING', [
    id,
    JSON.stringify(newSpace(at, m)),
  ])
  return get()
}
export async function persist(q: Query, id: string, s: Space, job?: string) {
  if (s.siteOwners) await syncPersonal(q, id, s)
  await q('UPDATE spaces SET data=$2,due=$3 WHERE id=$1', [
    id,
    JSON.stringify(s),
    s.nextRun ?? null,
  ])
  await invalidateTaskSources(q, id, s)
  if (!job) return
  const meeting = s.meetings.find((item) => item.id === job)
  if (!meeting) throw Error('Work must refer to a durable meeting')
  await q(
    'INSERT INTO work(id,space,available,expires) VALUES($1,$2,0,$3) ON CONFLICT DO NOTHING',
    [job, id, meeting.deadline],
  )
}
export async function claim(
  q: Query,
  id: string,
  token: string,
  expires: number,
) {
  return !!(
    await q(
      'INSERT INTO receipts(space,token,expires) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING token',
      [id, token, expires],
    )
  ).length
}
