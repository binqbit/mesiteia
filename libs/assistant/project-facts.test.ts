import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contact } from './colleagues'
import { facts, createNote } from './memory'
import { begin, finish, newSpace, sampleViewer, invalidate } from './standup'
import { control } from './workspace'
import {
  lockSpace,
  migrate,
  openDatabase,
  persist,
  type Database,
} from '../database/store'
import { Queue } from '../jobs/queue'

const at = Date.UTC(2026, 11, 17)
const maya = sampleViewer('maya')
const sam = sampleViewer('sam')

test('a peer uses only published wording and the worker uses only the sealed agenda', () => {
  const s = newSpace(at, 'LIVE')
  const note = createNote('I am blocked by a personal appointment.', 'maya', at)
  note.preview.push('Not an approved fact.')
  s.notes.maya.push(note)
  control(s, maya, { type: 'share', id: note.id, hours: 1 }, at)
  assert.deepEqual(s.projectFacts.maya, [
    { text: facts.blocked, until: at + 3600000 },
  ])
  // A private field or unpublished preview cannot become an answer at read time.
  note.preview = [facts.done]
  const channel = { projectFacts: s.projectFacts }
  const ask = { intent: 'ask', topic: 'blockers', recipient: 'Maya' } as const
  assert.equal(contact(channel, sam, ask, at).exchange?.answer, facts.blocked)
  assert.notEqual(
    contact(channel, sam, ask, at + 3600000).exchange?.answer,
    facts.blocked,
  )
  const id = begin(s, at)
  const m = s.meetings[0]
  assert.doesNotMatch(
    JSON.stringify(m.agenda),
    /personal|appointment|Not an approved|current task is complete/,
  )
  assert.equal(m.deadline, at + 3600000)
  s.projectFacts.maya = []
  assert.equal(
    finish(
      {
        meetings: [m],
        revision: s.revision,
        scheduled: s.scheduled,
        check: s.check,
      },
      id,
      at,
    ),
    true,
  )
  assert.match(JSON.stringify(m.record), /Work is blocked/)
  assert.equal(m.agenda, undefined)
})

test('a changed grant discards the pending agenda and refuses stale completion', () => {
  const s = newSpace(at, 'TEST')
  const id = begin(s, at)
  control(s, maya, { type: 'withdraw', id: s.notes.maya[0].id }, at)
  assert.equal(s.meetings[0].agenda, undefined)
  assert.equal(finish(s, id, at), false)
  assert.deepEqual(s.projectFacts.maya, [])
})

test('upgrading revokes legacy automatic grants and persists deliberate facts without notebook access by the discussion worker', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  await db.tx(async (q) => {
    const s = await lockSpace(q, 'sample', 'TEST', at)
    const n = createNote('I am blocked by PrivateCanary.', 'maya', at)
    n.sharedUntil = new Date(at + 30000).toISOString()
    s.notes.maya.push(n)
    invalidate(s)
    const id = begin(s, at)
    await persist(q, 'sample', s, id)
    await q("UPDATE spaces SET data=data-'projectFacts'")
    await q('UPDATE installation SET version=5')
  })
  await migrate(db, 'TEST')
  await migrate(db, 'TEST')
  const id = await db.tx(async (q) => {
    const s = await lockSpace(q, 'sample', 'TEST', at)
    assert.equal(s.meetings[0].agenda, undefined)
    assert.equal(s.notes.maya.length, 2)
    assert.equal(s.notes.maya[0].sharedUntil, undefined)
    assert.deepEqual(
      s.projectFacts.maya?.map((f) => f.text),
      [facts.blocked],
    )
    const id = begin(s, at)
    await persist(q, 'sample', s, id)
    return id
  })
  const projected: Database = {
    ...db,
    tx: (fn) =>
      db.tx((q) =>
        fn(async <R extends object>(sql: string, args?: unknown[]) => {
          const rows = await q<R>(sql, args)
          assert.doesNotMatch(
            JSON.stringify(rows),
            /PrivateCanary|notes|projectFacts|build 184|filters first/,
          )
          return rows
        }),
      ),
  }
  assert.equal(await new Queue(projected, 'TEST').consume(id, at), true)
  await db.tx(async (q) => {
    const s = await lockSpace(q, 'sample', 'TEST', at)
    assert.match(s.notes.maya[1].text, /PrivateCanary/)
    assert.match(JSON.stringify(s.meetings[0].record), /Work is blocked/)
  })
})
