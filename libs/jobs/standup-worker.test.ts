import assert from 'node:assert/strict'
import { test } from 'node:test'
import { begin, invalidate } from '../assistant/standup'
import {
  lockSpace,
  migrate,
  openDatabase,
  persist,
  type Database,
} from '../database/store'
import { demoFunding, standupOwner } from './budget'
import { Queue } from './queue'

const now = Date.UTC(2026, 11, 16)
const config = demoFunding({ OPENAI_API_KEY: 'mock' })!

function start(db: Database, space: string) {
  return db.tx(async (q) => {
    const s = await lockSpace(q, space, 'DEMO', now)
    const id = begin(s, now)
    await persist(q, space, s, id)
    return id
  })
}

function report(db: Database, space: string) {
  return db.tx(async (q) => {
    const s = await lockSpace(q, space, 'DEMO', now)
    const [ledger] = await q('SELECT * FROM spending WHERE space=$1', [space])
    return { meeting: s.meetings[0], ledger }
  })
}

function response() {
  return Response.json({
    status: 'completed',
    id: 'result',
    usage: { input_tokens: 100, output_tokens: 10 },
    output: [
      {
        type: 'message',
        content: [
          {
            type: 'output_text',
            text: JSON.stringify({
              order: [1, 2, 3, 0],
              clarify: [0],
              focus: 'blocking',
            }),
          },
        ],
      },
    ],
  })
}

test('the organizer funds one anonymous discussion and rechecks grants after delivery', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'DEMO')
  const transport = t.mock.fn<typeof fetch>(async () => response())
  const worker = new Queue(db, 'DEMO', config, transport)
  const id = await start(db, 'demo')
  const results = await Promise.all([
    worker.consume(id, now),
    worker.consume(id, now),
  ])
  assert.deepEqual(results.sort(), [false, true])
  assert.equal(await worker.consume(id, now + 30000), false)
  assert.equal(transport.mock.callCount(), 1)
  const body = String(transport.mock.calls[0].arguments[1]?.body)
  assert.doesNotMatch(body, /Maya|Sam\b|keyboard|shortcut|build 184/)
  const { meeting, ledger } = await report(db, 'demo')
  assert.equal(meeting.record?.discussion[0].role, 'maya')
  assert.equal(ledger.owner, standupOwner)
  assert.equal(Number(ledger.cost), 120)
  assert.equal(Number(ledger.reserved), 0)

  const revoke = new Queue(db, 'DEMO', config, async () => {
    await db.tx(async (q) => {
      const s = await lockSpace(q, 'withdraw', 'DEMO', now)
      invalidate(s)
      await persist(q, 'withdraw', s)
    })
    return response()
  })
  const withdrawn = await start(db, 'withdraw')
  assert.equal(await revoke.consume(withdrawn, now), false)
  const stale = await report(db, 'withdraw')
  assert.equal(stale.meeting.record, undefined)
  assert.equal(Number(stale.ledger.cost), 120)
  assert.equal(Number(stale.ledger.reserved), 0)
})

test('expired grants skip dispatch and an uncertain or declined request still yields a local report', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'DEMO')
  const offline = t.mock.fn<typeof fetch>(async () => {
    throw Error('Interrupted')
  })
  const worker = new Queue(db, 'DEMO', config, offline)
  assert.equal(
    await worker.consume(await start(db, 'late'), now + 86400000),
    false,
  )
  const slowCommit: Database = {
    ...db,
    tx: async (fn) => {
      const result = await db.tx(fn)
      await new Promise((resolve) => setTimeout(resolve, 5))
      return result
    },
  }
  const delayed = new Queue(slowCommit, 'DEMO', config, offline)
  const lastMoment = await start(db, 'last-moment')
  assert.equal(await delayed.consume(lastMoment, now + 86400000 - 1), false)
  const expired = await report(db, 'last-moment')
  assert.equal(expired.meeting.record, undefined)
  assert.equal(Number(expired.ledger.reserved), 0)
  assert.equal(Number(expired.ledger.cost), 0)
  const limited = new Queue(db, 'DEMO', { ...config, standup: 10 }, offline)
  assert.ok(await limited.consume(await start(db, 'limited'), now))
  assert.equal(offline.mock.callCount(), 0)
  const id = await start(db, 'uncertain')
  assert.ok(await worker.consume(id, now))
  assert.equal(await worker.consume(id, now + 60000), false)
  assert.equal(offline.mock.callCount(), 1)
  const result = await report(db, 'uncertain')
  assert.equal(result.meeting.record?.outcome, 'samples')
  assert.ok(Number(result.ledger.reserved) > 0)
  const rejected = new Queue(
    db,
    'DEMO',
    config,
    async () => new Response(null, { status: 429 }),
  )
  assert.ok(await rejected.consume(await start(db, 'rejected'), now))
  assert.equal(Number((await report(db, 'rejected')).ledger.reserved), 0)

  const interrupted = await start(db, 'crashed')
  await db.tx((q) =>
    q(
      'INSERT INTO spending(space,id,owner,day,reserved) VALUES($1,$2,$3,0,10)',
      ['crashed', 'standup/' + interrupted, standupOwner],
    ),
  )
  assert.ok(await worker.consume(interrupted, now))
  assert.equal(offline.mock.callCount(), 1)
  assert.equal(Number((await report(db, 'crashed')).ledger.reserved), 10)
})

test('a quiet slot is postponed in storage and TEST never dispatches to a provider', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const transport = t.mock.fn<typeof fetch>(async () => response())
  const queue = new Queue(db, 'TEST', config, transport)
  await db.tx(async (q) => {
    const s = await lockSpace(q, 'quiet', 'TEST', now)
    s.nextRun = now
    s.activity = { members: { sam: { last: now } }, latest: now + 1800000 }
    await persist(q, 'quiet', s)
  })
  await queue.schedule(now)
  const moved = await db.tx((q) => lockSpace(q, 'quiet', 'TEST', now))
  assert.equal(moved.nextRun, now + 1800000)
  assert.equal(moved.meetings.length, 0)
  await queue.schedule(moved.nextRun!)
  const due = await db.tx((q) => lockSpace(q, 'quiet', 'TEST', now))
  assert.equal(due.meetings.length, 1)
  assert.ok(await queue.consume(due.meetings[0].id, moved.nextRun!))
  assert.equal(transport.mock.callCount(), 0)
})
