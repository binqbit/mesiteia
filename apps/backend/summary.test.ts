import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { CallSummaries } from './ai/summary'
import { demoFunding } from './ai/budget'
import { callContext, recall, voiceTask } from './ai/voice-context'
import { Commands } from './commands'
import { RealtimeCalls } from './voice'
import { sampleViewer } from '../../libs/assistant/standup'
import { lockSpace, migrate, openDatabase } from '../../libs/database/store'
import { history } from '../../libs/database/summaries'

const config = demoFunding({ OPENAI_API_KEY: 'mock' })!
const v = sampleViewer('maya', 'TEST')
const allocation = { space: 'a', owner: 'maya', id: 'call' }
const turns = [
  {
    seq: 2,
    text: 'I hear you.',
    role: 'assistant' as const,
    interrupted: false,
  },
  {
    seq: 1,
    text: 'synthetic text that should never be stored verbatim',
    role: 'user' as const,
    interrupted: false,
  },
]
const output = {
  title: 'Release plan',
  summary: 'Review the release on Thursday. The client still needs to confirm.',
  continuity: 'Thursday is tentative.',
}
function response() {
  return Response.json({
    id: 'response',
    status: 'completed',
    usage: { input_tokens: 150, output_tokens: 120 },
    output: [
      {
        type: 'message',
        content: [{ type: 'output_text', text: JSON.stringify(output) }],
      },
    ],
  })
}

test('voice summaries retain context, never raw speech, and respect deletion while in flight', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const commands = new Commands(db)
  await commands.execute('a', v)
  let count = 0
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  const writer = new CallSummaries(db, config, async (_, init) => {
    count++
    const body = JSON.parse(String(init?.body))
    assert.equal(body.store, false)
    assert.equal(JSON.parse(body.input).turns[0].seq, 1)
    if (count === 2) await wait
    return response()
  })
  const id = randomUUID()
  await writer.begin(allocation, v.role, id, turns, [])
  await writer.close()
  await writer.begin(allocation, v.role, id, turns, [])
  assert.equal(count, 1)
  const read = {
    type: 'readConversation' as const,
    requestId: randomUUID(),
    id,
  }
  const result = await commands.execute('a', v, read)
  assert.equal(result.conversation?.summary, output.summary)
  assert.equal(result.state.history?.[0].status, 'ready')
  assert.doesNotMatch(
    JSON.stringify(result.state),
    /Thursday is tentative|synthetic text/,
  )
  await assert.rejects(commands.execute('a', sampleViewer('sam', 'TEST'), read))
  await assert.rejects(commands.execute('b', v, read))
  await db.tx(async (q) => {
    const s = await lockSpace(q, 'a', 'TEST', Date.now())
    const { context, privateExcerpts } = await callContext(q, 'a', v, s)
    assert.match(context, /Thursday is tentative/)
    const matches = (await recall(q, 'a', v, s, 'Thursday')).previousCalls
    for (const query of [
      'Why Thursday is tentative?',
      'The client still needs to confirm',
    ]) {
      await assert.rejects(
        voiceTask(
          q,
          allocation,
          v,
          {
            action: 'accept',
            kind: 'web',
            text: query,
            query,
          },
          randomUUID(),
          [...privateExcerpts, ...matches.map((m) => m.excerpt)],
        ),
        /public topic/,
      )
    }
    assert.equal(
      (await recall(q, 'a', v, s, 'Thursday')).previousCalls.length,
      1,
    )
    assert.doesNotMatch(
      JSON.stringify(await q('SELECT * FROM call_summaries')),
      /synthetic text|I hear you/,
    )
  })
  const second = randomUUID()
  await writer.begin(allocation, v.role, second, turns, [])
  assert.equal(
    (await db.tx((q) => history(q, 'a', 'maya')))[0].status,
    'summarizing',
  )
  for (const target of [id, second])
    await commands.execute('a', v, {
      type: 'deleteConversation',
      id: target,
      requestId: randomUUID(),
    })
  release()
  await writer.close()
  assert.deepEqual(await db.tx((q) => history(q, 'a', 'maya')), [])
  const [unsettled] = await db.tx((q) =>
    q('SELECT count(*) FROM spending WHERE reserved>0'),
  )
  assert.equal(Number(unsettled.count), 0)
})

test('task receipts survive a call and status reads never start work or reveal another owner', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const commands = new Commands(db)
  await commands.execute('a', v)
  for (const query of ['Who is Maya?', 'ALD-42 details', 'Search API v2']) {
    await assert.rejects(
      db.tx((q) =>
        voiceTask(
          q,
          allocation,
          v,
          { action: 'accept', kind: 'web', text: 'Search', query },
          randomUUID(),
          [],
        ),
      ),
    )
  }
  const args = {
    action: 'accept' as const,
    kind: 'web' as const,
    text: 'Check the reader library',
    query: 'What is Readium?',
  }
  await db.tx((q) => voiceTask(q, allocation, v, args, 'original', []))
  const task = (await commands.execute('a', v)).state.tasks![0]
  await db.tx((q) =>
    voiceTask(q, allocation, v, { action: 'status', id: task.id }, 'check', []),
  )
  assert.equal((await commands.execute('a', v)).state.tasks?.length, 1)
  assert.equal(
    (await commands.execute('a', sampleViewer('sam', 'TEST'))).state.tasks,
    undefined,
  )
  await assert.rejects(
    commands.execute('a', sampleViewer('sam', 'TEST'), {
      type: 'forgetTask',
      id: task.id,
      version: 1,
      requestId: randomUUID(),
    }),
  )
  await commands.execute('a', v, {
    type: 'cancelTask',
    id: task.id,
    version: 1,
    requestId: randomUUID(),
  })
  assert.equal(
    (await commands.execute('a', v)).state.tasks?.[0].status,
    'cancelled',
  )
  await commands.execute('a', v, { type: 'reset', requestId: randomUUID() })
  assert.equal((await commands.execute('a', v)).state.tasks, undefined)
})

test('demo reset waits for calls in the same workspace, including the other participant', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const commands = new Commands(db, config)
  let started!: () => void, close!: () => void
  const opening = new Promise<void>((resolve) => {
    started = resolve
  })
  const finish = new Promise<void>((resolve) => {
    close = resolve
  })
  t.mock.method(RealtimeCalls.prototype, 'open', async () => {
    started()
    await finish
    throw Error('Test call closed')
  })
  const call = commands.execute('a', v, {
    type: 'call',
    requestId: randomUUID(),
    sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n',
  })
  const reset = (space: string) =>
    commands.execute(space, sampleViewer('sam', 'TEST'), {
      type: 'reset',
      requestId: randomUUID(),
    })
  await Promise.race([opening, call])
  try {
    await assert.rejects(reset('a'), /End active calls/)
    await reset('b')
  } finally {
    close()
    await assert.rejects(call, /connect to OpenAI/)
  }
  await reset('a')
  await commands.close()
})
