import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  migrate,
  openDatabase,
  lockSpace,
  persist,
  type Database,
} from '../database/store'
import { observe } from '../assistant/scheduling'
import { createNote } from '../assistant/memory'
import { demoFunding } from './budget'
import { runMemory } from './memory-worker'
import { personalContext } from '../assistant/context'
import { sampleViewer } from '../assistant/standup'
import { view } from '../assistant/workspace'

const at = Date.parse('2026-12-31T19:01:00Z')
const next = Date.parse('2026-12-31T22:03:00Z')
const viewer = sampleViewer('maya', 'TEST')
const config = demoFunding({ OPENAI_API_KEY: 'mock' })!
const zone = 'Europe/Kyiv'

async function initial(db: Database) {
  await migrate(db, 'TEST')
  await db.tx(async (q) => {
    const s = await lockSpace(q, 'x', 'TEST', at)
    observe(s, 'maya', at, 'owner', 'activity', zone)
    s.notes.maya = [createNote('Prepare a release checklist.', 'maya', at)]
    s.notes.sam = [createNote('Sam private detail', 'sam', at)]
    await persist(q, 'x', s)
  })
}
function context(db: Database, now: number, day?: string) {
  return db.tx(async (q) => {
    const s = await lockSpace(q, 'x', 'TEST', now)
    return personalContext(q, 'x', s, view(s, viewer, now), now, day)
  })
}
async function drain(
  db: Database,
  now: number,
  fetcher: typeof fetch,
  cfg = config,
) {
  for (let n = 0; n < 30; n++) {
    if (!(await runMemory(db, cfg, now, fetcher))) return
  }
  assert.fail('Expected the queue to drain')
}

function fake(summary: string) {
  return Response.json({
    id: crypto.randomUUID(),
    status: 'completed',
    usage: { input_tokens: 300, output_tokens: 120 },
    output: [
      {
        type: 'message',
        content: [
          {
            type: 'output_text',
            text: JSON.stringify({
              summary,
              preferences: ['Prefers a checklist.'],
            }),
          },
        ],
      },
    ],
  })
}
test('a closed local day feeds the right month and ISO week exactly once, until forgotten', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await initial(db)
  const prompts: string[] = []
  const server: typeof fetch = async (_url, options) => {
    const req = JSON.parse(String(options?.body))
    assert.equal(req.store, false)
    assert.doesNotMatch(req.input, /Sam private detail/)
    const name = req.text.format.name
    prompts.push(name)
    if (name === 'personal_month')
      assert.match(req.input, /Daily release reminder/)
    return fake(
      name === 'personal_day'
        ? 'Daily release reminder.'
        : 'Release checklist for December.',
    )
  }
  await drain(db, at, server)
  assert.equal(prompts.length, 0)
  await drain(db, next, server)
  const closed = await context(db, next)
  assert.equal(closed.today.start, '2027-01-01')
  assert.equal(closed.today.count, 0)
  assert.equal(closed.yesterday.closed, true)
  assert.match(closed.yesterday.summary, /Daily release reminder/)
  assert.equal(closed.week.start, '2026-12-28')
  assert.equal(closed.week.closed, false)
  assert.equal(closed.month.count, 0)
  assert.match(closed.previousMonth.summary, /December/)
  assert.equal(closed.previousMonth.closed, true)
  assert.deepEqual(closed.longTerm, ['Prefers a checklist.'])
  const monday = Date.parse('2027-01-04T10:00Z')
  await drain(db, monday, server)
  await drain(db, monday, server)
  assert.deepEqual(prompts, ['personal_day', 'personal_month', 'personal_week'])
  const historical = await context(db, monday, '2026-12-31')
  assert.equal(historical.week.closed, true)
  assert.equal(historical.today.summary, closed.yesterday.summary)
  await db.tx(async (q) => {
    const s = await lockSpace(q, 'x', 'TEST', monday)
    s.notes.maya = []
    await persist(q, 'x', s)
  })
  const cleaned = await context(db, monday, '2026-12-31')
  assert.doesNotMatch(JSON.stringify(cleaned), /release|checklist/i)
  const charges = await db.tx((q) => q('SELECT cost,reserved FROM spending'))
  assert.equal(charges.length, 3)
  assert.ok(
    charges.every((r) => Number(r.cost) > 0 && Number(r.reserved) === 0),
  )
})

test('a late synthesis cannot restore a source deleted while the provider was running', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await initial(db)
  let count = 0
  await drain(db, next, async () => {
    count++
    await db.tx(async (q) => {
      const s = await lockSpace(q, 'x', 'TEST', next)
      s.notes.maya = []
      await persist(q, 'x', s)
    })
    return fake('Should not be restored.')
  })
  assert.equal(count, 1)
  assert.equal((await context(db, next)).yesterday.count, 0)
  const [r] = await db.tx((q) => q('SELECT cost,reserved FROM spending'))
  assert.ok(Number(r.cost) > 0 && Number(r.reserved) === 0)
})

test('an exhausted organizer budget leaves the local recap in place without a request', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await initial(db)
  let attempts = 0
  await drain(
    db,
    next,
    async () => {
      attempts++
      throw Error('must not run')
    },
    { ...config, person: 1 },
  )
  assert.equal(attempts, 0)
  assert.match(
    (await context(db, next)).previousMonth.summary,
    /release checklist/,
  )
})

test('voice-only funding leaves calendar processing local', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await initial(db)
  let sent = 0
  await drain(
    db,
    next,
    async () => {
      sent++
      return fake('Unexpected.')
    },
    { ...config, chat: false },
  )
  assert.equal(sent, 0)
  assert.match((await context(db, next)).yesterday.summary, /release checklist/)
})
