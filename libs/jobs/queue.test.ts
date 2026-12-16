import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  lockSpace,
  migrate,
  openDatabase,
  persist,
  claim,
} from '../database/store'
import { Queue } from './queue'
import { begin } from '../assistant/standup'
test('durable scheduling, lease recovery, deduplication and mode guard', async () => {
  const db = await openDatabase('memory://')
  try {
    await migrate(db, 'TEST')
    await migrate(db, 'TEST')
    await assert.rejects(migrate(db, 'DEMO'))
    const worker = new Queue(db, 'TEST')
    const t = Date.now()
    const id = await db.tx(async (q) => {
      const s = await lockSpace(q, 'a', 'TEST', t)
      const id = begin(s, t)
      await persist(q, 'a', s, id)
      assert.ok(await claim(q, 'a', 'one', t + 10000))
      assert.equal(await claim(q, 'a', 'one', t + 10000), false)
      return id
    })
    await assert.rejects(
      worker.relay(async () => {
        throw Error('broker down')
      }, t),
    )
    const delivered: string[] = []
    const send = async (key: string) => {
      delivered.push(key)
    }
    await worker.relay(send, t + 100)
    assert.deepEqual(delivered, [])
    await worker.relay(send, t + 16000)
    await worker.relay(send, t + 47000)
    assert.deepEqual(delivered, [id, id])
    assert.equal(await worker.consume(id, t + 48000), true)
    assert.equal(await worker.consume(id, t + 49000), false)
    await db.tx(async (q) => {
      const s = await lockSpace(q, 'a', 'TEST', t)
      assert.equal(s.meetings[0].record?.outcome, 'samples')
      s.nextRun = t
      s.scheduled = { maya: true, sam: true }
      await persist(q, 'a', s)
    })
    await worker.schedule(t + 50000)
    await worker.schedule(t + 50001)
    await worker.relay(send, t + 50001)
    assert.equal(delivered.length, 3)
    await worker.relay(send, t + 2 * 86400000)
    assert.equal(delivered.length, 3, 'expired items are no longer published')
  } finally {
    await db.close()
  }
})
