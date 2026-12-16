import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { TaskChange } from '../common/tasks'
import { lockSpace, migrate, openDatabase, persist } from '../database/store'
import { demoFunding } from './budget'
import { changeTask, listTasks } from './tasks'
import { verifiedResult } from './task-agent'
import { runNextTask } from './task-worker'

const config = demoFunding({ OPENAI_API_KEY: 'local-fixture' })!
const analysis = {
  action: 'accept',
  kind: 'analysis',
  brief: 'Plan the build 184 staging test.',
} as const
const web = {
  action: 'accept',
  kind: 'web',
  brief: 'Explain for our internal project.',
  query: 'HTTP caching',
} as const

async function setup(t: TestContext) {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  let command = 0
  const send = (change: TaskChange) =>
    db.tx(async (q) => {
      await lockSpace(q, 'test', 'TEST', Date.now())
      return changeTask(
        q,
        'test',
        'maya',
        'billing-user',
        String(++command),
        change,
      )
    })
  const read = () => db.tx((q) => listTasks(q, 'test', 'maya'))
  const charges = () =>
    db.tx((q) => q('SELECT owner, cost, reserved FROM spending'))
  const step = (transport: typeof fetch = unexpected) =>
    runNextTask(db, config, transport)
  return { db, send, read, step, charges }
}
const unexpected: typeof fetch = async () => {
  throw Error('Unexpected transport call')
}
function result(text: string, annotations?: unknown[]) {
  return Response.json({
    id: 'receipt',
    status: 'completed',
    usage: { input_tokens: 100, output_tokens: 100 },
    output: [
      ...(annotations
        ? [{ type: 'web_search_call', status: 'completed' }]
        : []),
      {
        type: 'message',
        content: [{ type: 'output_text', text, annotations }],
      },
    ],
  })
}
const answer = () =>
  result(
    JSON.stringify({
      status: 'completed',
      answer: 'Run staging checks.',
      evidence: [1],
    }),
  )

test('a new worker resumes the private plan and charges once even with competing workers', async (t) => {
  const { db, send, step, read, charges } = await setup(t)
  await send(analysis)
  assert.equal(await step(), true)
  const [planned] = await read()
  assert.equal(planned.status, 'planning')
  assert.match(planned.progress!, /1 relevant private note/)
  assert.deepEqual(await charges(), [])
  const requests: string[] = []
  const transport: typeof fetch = async (_url, options) => {
    requests.push(String(options!.body))
    return answer()
  }
  await Promise.all([step(transport), step(transport)])
  const [ready] = await read()
  assert.equal(requests.length, 1)
  assert.equal(ready.status, 'completed')
  assert.equal(ready.result, 'Run staging checks.')
  const payload = JSON.parse(requests[0])
  assert.equal(payload.store, false)
  assert.equal(payload.tools, undefined)
  assert.match(payload.input, /cursor is fixed/)
  assert.doesNotMatch(payload.input, /keyboard shortcut|billing-user/)
  const [charge] = await charges()
  assert.equal(charge.owner, 'billing-user')
  assert.equal(Number(charge.reserved), 0)
  assert.equal(Number(charge.cost), 525)
  assert.equal(await step(), false)
  await db.tx(async (q) => {
    const s = await lockSpace(q, 'test', 'TEST', Date.now())
    s.notes.maya = []
    await persist(q, 'test', s)
  })
  assert.equal((await read())[0].result, undefined)
})

test('public work sends only the query, validates citations and blocks copied private phrases', async (t) => {
  const { send, step, read, charges } = await setup(t)
  await send(web)
  await step()
  let body = ''
  await step(async (_url, options) => {
    body = String(options!.body)
    return result('HTTP caching uses freshness.', [
      {
        type: 'url_citation',
        title: 'Private',
        url: 'https://user:pass@example.com',
      },
      { type: 'url_citation', title: 'Unknown', url: 'javascript:alert(1)' },
      {
        type: 'url_citation',
        title: 'Public',
        url: 'https://example.com/caching',
      },
    ])
  })
  assert.equal(JSON.parse(body).input, web.query)
  assert.equal(JSON.parse(body).max_tool_calls, 1)
  assert.doesNotMatch(body, /internal project|billing-user|184|staging/)
  const [ready] = await read()
  assert.equal(ready.status, 'completed')
  assert.deepEqual(ready.sources, [
    { title: 'Public', url: 'https://example.com/caching' },
  ])
  assert.equal(Number((await charges())[0].cost), 10525)
  const rejected = await send({ ...web, query: 'Why is the cursor is fixed?' })
  await step()
  assert.equal(
    (await read()).find((t) => t.id === rejected.id)?.status,
    'waiting',
  )
  const uncited = await send(web)
  await step()
  await step(async () => result('Trust me.', []))
  const failed = (await read()).find((t) => t.id === uncited.id)
  assert.equal(failed?.status, 'failed')
  assert.equal(failed?.result, undefined)
})

test('updates, cancellation and forgotten inputs suppress late output but still meter usage', async (t) => {
  const { db, send, read, step, charges } = await setup(t)
  const { id } = await send(analysis)
  await step()
  await step(async () => {
    await send({
      action: 'update',
      id,
      version: 1,
      brief: 'Review staging alternatives.',
    })
    return answer()
  })
  assert.equal((await read())[0].status, 'accepted')
  await step()
  await step(async () => {
    await send({ action: 'cancel', id, version: 2 })
    return answer()
  })
  assert.equal((await read())[0].status, 'cancelled')
  const active = await send(analysis)
  await step()
  await step(async () => {
    await db.tx(async (q) => {
      const s = await lockSpace(q, 'test', 'TEST', Date.now())
      s.notes.maya = []
      await persist(q, 'test', s)
    })
    return answer()
  })
  const tasks = await read()
  assert.equal(tasks.find((task) => task.id === active.id)?.status, 'waiting')
  assert.ok(tasks.every((t) => !t.result))
  const usage = await charges()
  assert.equal(usage.length, 3)
  assert.ok(
    usage.every(
      (charge) => Number(charge.cost) === 525 && Number(charge.reserved) === 0,
    ),
  )
})

test('unknown dispatch is never replayed, rejection releases its hold and insufficient funds skip transport', async (t) => {
  const { db, send, step, read, charges } = await setup(t)
  const active = await send(analysis)
  await step()
  let calls = 0
  await step(async () => {
    calls++
    throw Error('private transport details')
  })
  const [unknown] = await read()
  assert.equal(unknown.status, 'unknown')
  assert.doesNotMatch(unknown.error!, /private transport/)
  assert.ok(Number((await charges())[0].reserved) > 0)
  await db.tx((q) =>
    q("UPDATE voice_tasks SET status='running',updated=0 WHERE id=$1", [
      active.id,
    ]),
  )
  const decline = async () => {
    calls++
    return new Response(null, { status: 429 })
  }
  await step(decline)
  assert.equal((await read())[0].status, 'unknown')
  assert.equal(calls, 1)
  const next = await send(analysis)
  await step()
  await step(decline)
  assert.equal(calls, 2)
  assert.equal(
    (await read()).find((task) => task.id === next.id)?.status,
    'failed',
  )
  assert.equal(
    (await charges()).filter((c) => Number(c.reserved) === 0).length,
    1,
  )
  const limited = await send(analysis)
  await step()
  await runNextTask(db, { ...config, person: 100 }, decline)
  assert.equal(
    (await read()).find((task) => task.id === limited.id)?.status,
    'failed',
  )
  assert.equal(calls, 2)
  assert.equal((await charges()).length, 2)
})

test('analysis requests input only on a validated question and rejects missing note references', () => {
  const verify = (evidence: number[], answer = 'Which version?') =>
    verifiedResult(
      {
        id: 'fixture',
        cost: 100,
        completed: true,
        output: [
          {
            type: 'message',
            content: [
              {
                type: 'output_text',
                text: JSON.stringify({
                  status: 'waiting',
                  answer,
                  evidence,
                }),
              },
            ],
          },
        ],
      },
      'analysis',
      1,
    )
  assert.deepEqual(verify([1]), { status: 'waiting', error: 'Which version?' })
  assert.equal(verify([2]).status, 'failed')
  assert.equal(verify([1], 'Invalid\0answer').status, 'failed')
  assert.equal(verify([1], 'Invalid\ud800answer').status, 'failed')
  assert.equal(verify([1], 'Clarify the design 🎨').status, 'waiting')
})
