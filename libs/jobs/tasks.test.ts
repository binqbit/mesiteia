import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TaskChange } from '../common/tasks'
import {
  lockSpace,
  migrate,
  openDatabase,
  persist,
  validate,
} from '../database/store'
import { changeTask, clearTasks, forgetTask, listTasks } from './tasks'

test('task commands are owner-scoped, versioned and durable across a schema upgrade', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  const first = await db.tx(async (q) => {
    // Relevant pre-upgrade tables installed by versions 1 and 2.
    await q(
      'CREATE TABLE installation (id int PRIMARY KEY, mode text NOT NULL, version int NOT NULL)',
    )
    await q("INSERT INTO installation VALUES (1,'TEST',2)")
    await q(
      'CREATE TABLE spaces (id text PRIMARY KEY, data jsonb NOT NULL, due bigint)',
    )
    await q(
      'CREATE TABLE receipts (space text NOT NULL, token text NOT NULL, expires bigint NOT NULL, PRIMARY KEY(space,token))',
    )
    const s = await lockSpace(q, 'a', 'TEST', Date.now())
    await lockSpace(q, 'b', 'TEST', Date.now())
    return s.notes.maya[0].id
  })
  await assert.rejects(validate(db, 'TEST'))
  await migrate(db, 'TEST')
  await migrate(db, 'TEST')
  await validate(db, 'TEST')
  const send = (
    operation: string,
    change: TaskChange,
    role: 'maya' | 'sam' = 'maya',
  ) =>
    db.tx(async (q) => {
      await lockSpace(q, 'a', 'TEST', Date.now())
      return changeTask(q, 'a', role, 'payer-' + role, operation, change)
    })
  const list = (space = 'a', role: 'maya' | 'sam' = 'maya') =>
    db.tx((q) => listTasks(q, space, role))
  const accept = {
    action: 'accept',
    kind: 'analysis',
    brief: 'Compare build options.',
  } as const
  const task = await send('original', accept)
  assert.equal(task.status, 'accepted')
  assert.equal('payer' in task, false)
  assert.deepEqual(await send('original', accept), task)
  assert.deepEqual(await list(), [task])
  assert.deepEqual(await list('a', 'sam'), [])
  assert.deepEqual(await list('b'), [])
  const cancel = { action: 'cancel', id: task.id, version: 1 } as const
  await assert.rejects(send('cancel', cancel, 'sam'))
  const update = {
    action: 'update',
    id: task.id,
    version: 1,
    brief: 'Focus on build 184.',
  } as const
  const revised = await send('revision', update)
  assert.equal(revised.version, 2)
  assert.equal(revised.brief, update.brief)
  assert.deepEqual(await send('revision', update), revised)
  await assert.rejects(send('late', cancel))
  await assert.rejects(db.tx((q) => forgetTask(q, 'a', 'maya', task.id, 1)))

  await db.tx(async (q) => {
    const s = await lockSpace(q, 'a', 'TEST', Date.now())
    assert.equal(s.notes.maya[0].id, first)
    await q(
      "UPDATE voice_tasks SET note_ids=$1,status='completed',result='Private output' WHERE id=$2",
      [[first], task.id],
    )
    s.notes.sam = []
    await persist(q, 'a', s)
    assert.equal((await listTasks(q, 'a', 'maya'))[0].result, 'Private output')
    s.notes.maya = []
    await persist(q, 'a', s)
  })
  const [stale] = await list()
  assert.equal(stale.status, 'waiting')
  assert.equal(stale.result, undefined)
  assert.equal(stale.version, 3)
  const cancelled = await send('stop', { ...cancel, version: 3 })
  assert.equal(cancelled.status, 'cancelled')
  await db.tx((q) => forgetTask(q, 'a', 'maya', task.id, cancelled.version))
  assert.deepEqual(await list(), [])
  await assert.rejects(send('original', accept))
  for (const query of [
    undefined,
    'a@company.com',
    'https://internal',
    'ALD-42',
    'a\nb',
  ]) {
    await assert.rejects(send('unsafe', { ...accept, kind: 'web', query }))
  }
  await send('public', { ...accept, kind: 'web', query: 'HTTP caching' })
  await send('second', accept)
  await send('third', accept)
  await assert.rejects(send('fourth', accept))
  await db.tx((q) => clearTasks(q, 'a'))
  assert.deepEqual(await list(), [])
})
