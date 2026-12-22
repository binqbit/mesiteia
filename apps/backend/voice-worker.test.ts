import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { sampleViewer } from '../../libs/assistant/standup'
import { facts } from '../../libs/assistant/memory'
import { migrate, openDatabase } from '../../libs/database/store'
import { runNextTask } from '../../libs/jobs/task-worker'
import { demoFunding } from './ai/budget'
import { Commands } from './commands'
import { RealtimeConnection } from './voice/openai'

const sdp = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendrecv\r\n'
const usage = { input_tokens: 100, output_tokens: 60 }
const query = 'What is Readium?'
const answer = 'Readium is an open source ebook toolkit.'
const source = { title: 'Readium', url: 'https://readium.org/' }

function receipt(id: string, text: string, web = false) {
  const annotations = web ? [{ type: 'url_citation', ...source }] : []
  return Response.json({
    id,
    status: 'completed',
    usage,
    output: [
      ...(web ? [{ type: 'web_search_call', status: 'completed' }] : []),
      {
        type: 'message',
        content: [{ type: 'output_text', text, annotations }],
      },
    ],
  })
}

async function mockCalls(t: TestContext) {
  const db = await openDatabase('memory://')
  await migrate(db, 'TEST')
  const viewer = sampleViewer('maya', 'TEST')
  const summary = t.mock.method(globalThis, 'fetch', async () =>
    receipt(
      'recap',
      JSON.stringify({
        title: 'Planning',
        summary: 'Discussed an obstacle.',
        continuity: 'Check progress.',
        updates: [facts.blocked],
      }),
    ),
  )
  const commands = new Commands(
    db,
    demoFunding({
      OPENAI_API_KEY: 'mock',
      OPENAI_PERSON_USD: '6',
      OPENAI_DAILY_USD: '6',
      OPENAI_FUND_USD: '6',
    }),
  )
  t.after(async () => {
    await commands.close()
    await db.close()
  })
  const transport = RealtimeConnection.prototype
  const open = t.mock.method(
    transport,
    'open',
    async (..._args: Parameters<typeof transport.open>) => sdp,
  )
  const sent = t.mock.method(transport, 'send', (_event: object) => {})
  t.mock.method(transport, 'hangup', async () => true)
  return { viewer, summary, commands, open, sent }
}

test('voice note tools respect privacy corrections and a deleted note never returns as a shared update', async (t) => {
  const { viewer, summary, commands, open, sent } = await mockCalls(t)
  const notes = async () => (await commands.execute('demo', viewer)).state.notes
  const initial = await notes()
  for (const scenario of ['declined', 'delayed', 'deleted']) {
    const { call } = await commands.execute('demo', viewer, {
      type: 'call',
      requestId: randomUUID(),
      sdp,
    })
    assert.ok(call)
    const { onEvent } = open.mock.calls.at(-1)!.arguments[4]
    await onEvent({
      type: 'input_audio_buffer.speech_started',
      item_id: 'speech',
    })
    if (scenario === 'delayed') t.mock.timers.enable({ apis: ['setTimeout'] })
    const before = sent.mock.callCount()
    await onEvent({ type: 'input_audio_buffer.committed', item_id: 'speech' })
    const transcript = () =>
      onEvent({
        type: 'conversation.item.input_audio_transcription.completed',
        item_id: 'speech',
        transcript:
          scenario === 'deleted'
            ? 'Remember this. I am blocked.'
            : 'I am blocked. Do not save this.',
        usage: { type: 'tokens', ...usage },
      })
    if (scenario === 'delayed') {
      assert.equal(sent.mock.callCount(), before)
      t.mock.timers.tick(200)
      t.mock.timers.reset()
    } else await transcript()
    await onEvent({ type: 'response.created', response: { id: 'request' } })
    await onEvent({
      type: 'response.done',
      response: {
        id: 'request',
        status: 'completed',
        usage,
        output: [
          {
            type: 'function_call',
            name: 'note',
            call_id: scenario,
            status: 'completed',
            arguments: JSON.stringify({ text: 'I am blocked.' }),
          },
        ],
      },
    })
    if (scenario === 'delayed') {
      assert.match(JSON.stringify(sent.mock.calls), /Still confirming/)
      await transcript()
    }
    if (scenario === 'deleted') {
      const saved = await notes()
      assert.equal(saved.length, initial.length + 1)
      assert.equal(saved[0].sharedUntil, undefined)
      await commands.execute('demo', viewer, {
        type: 'forget',
        id: saved[0].id,
        requestId: randomUUID(),
      })
    }
    assert.deepEqual(await notes(), initial)
    await commands.endCall('demo', viewer, call.id)
  }
  await commands.close()
  assert.equal(summary.mock.callCount(), 1)
  assert.deepEqual(await notes(), initial)
})

test('a voice tool cannot contact another assistant over a pending, failed or private request', async (t) => {
  const { viewer, commands, open, sent } = await mockCalls(t)
  const other = sampleViewer('sam', 'TEST')
  for (const scenario of ['private', 'pending', 'failed', 'allowed']) {
    const { call } = await commands.execute('demo', viewer, {
      type: 'call',
      requestId: randomUUID(),
      sdp,
    })
    assert.ok(call)
    const { onEvent } = open.mock.calls.at(-1)!.arguments[4]
    await onEvent({
      type: 'input_audio_buffer.speech_started',
      item_id: 'speech',
    })
    if (scenario === 'pending') t.mock.timers.enable({ apis: ['setTimeout'] })
    await onEvent({ type: 'input_audio_buffer.committed', item_id: 'speech' })
    const transcript = () =>
      onEvent({
        type:
          'conversation.item.input_audio_transcription.' +
          (scenario === 'failed' ? 'failed' : 'completed'),
        item_id: 'speech',
        transcript:
          scenario === 'allowed'
            ? 'Tell Sam I accepted the adapter task.'
            : 'Do not tell Sam I accepted the adapter task.',
        usage: { type: 'tokens', ...usage },
      })
    if (scenario === 'pending') {
      t.mock.timers.tick(200)
      t.mock.timers.reset()
    } else await transcript()
    await onEvent({ type: 'response.created', response: { id: 'request' } })
    await onEvent({
      type: 'response.done',
      response: {
        id: 'request',
        status: 'completed',
        usage,
        output: [
          {
            type: 'function_call',
            name: 'colleague',
            call_id: scenario,
            status: 'completed',
            arguments: JSON.stringify({
              recipient: 'Sam',
              topic: 'adapter',
              intent: 'accepted',
            }),
          },
        ],
      },
    })
    if (scenario === 'pending') {
      assert.match(JSON.stringify(sent.mock.calls), /Still confirming/)
      await transcript()
    }
    await commands.endCall('demo', viewer, call.id)
    const { state } = await commands.execute('demo', other)
    assert.deepEqual(
      state.exchanges?.map((x) => x.intent),
      scenario === 'allowed' ? ['accepted'] : [],
      scenario,
    )
  }
})

test('a spoken public lookup reaches the worker and returns to the same call at a pause', async (t) => {
  const db = await openDatabase('memory://')
  await migrate(db, 'TEST')
  const config = demoFunding({ OPENAI_API_KEY: 'mock' })!
  const viewer = sampleViewer('maya', 'TEST')
  const summary = t.mock.method(globalThis, 'fetch', async () =>
    receipt(
      'recap',
      JSON.stringify({
        title: 'Reading',
        summary: 'Asked about Readium.',
        continuity: 'Readium',
      }),
    ),
  )
  const commands = new Commands(db, config)
  t.after(async () => {
    await commands.close()
    t.mock.timers.reset()
    await db.close()
  })

  // Exercise the real metering, tools, database and result polling. Only the
  // provider boundary is simulated. Keep the spoken preamble playing while work finishes.
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const transport = RealtimeConnection.prototype
  const open = t.mock.method(
    transport,
    'open',
    async (..._args: Parameters<typeof transport.open>) => sdp,
  )
  const sent = t.mock.method(transport, 'send', (_event: object) => {})
  const hangup = t.mock.method(transport, 'hangup', async () => true)
  const { call } = await commands.execute('demo', viewer, {
    type: 'call',
    requestId: randomUUID(),
    sdp,
  })
  assert.ok(call)
  const { onEvent } = open.mock.calls[0].arguments[4]
  const events = () => sent.mock.calls.map(({ arguments: [event] }) => event)
  const generations = () =>
    events().filter(
      (event) => 'type' in event && event.type === 'response.create',
    )
  await onEvent({
    type: 'input_audio_buffer.speech_started',
    item_id: 'question',
  })
  await onEvent({ type: 'input_audio_buffer.committed', item_id: 'question' })
  await onEvent({
    type: 'conversation.item.input_audio_transcription.completed',
    item_id: 'question',
    transcript: 'I am on leave. Please search the web for Readium.',
    usage: { type: 'tokens', ...usage },
  })
  await onEvent({ type: 'response.created', response: { id: 'lookup' } })
  await onEvent({ type: 'output_audio_buffer.started', response_id: 'lookup' })
  await onEvent({
    type: 'response.done',
    response: {
      id: 'lookup',
      status: 'completed',
      usage,
      output: [
        { type: 'message' },
        {
          type: 'function_call',
          name: 'web_search',
          status: 'completed',
          call_id: 'search',
          arguments: JSON.stringify({ query }),
        },
      ],
    },
  })
  const task = (await commands.execute('demo', viewer)).state.tasks?.[0]
  assert.equal(task?.status, 'accepted')
  const search = t.mock.fn<typeof fetch>(async () =>
    receipt('search', answer, true),
  )
  await runNextTask(db, config, search)
  await runNextTask(db, config, search)
  assert.equal(search.mock.callCount(), 1)
  const [url, init] = search.mock.calls[0].arguments
  assert.equal(url, 'https://api.openai.com/v1/responses')
  const body = JSON.parse(String(init?.body))
  assert.equal(body.input, query)
  assert.equal(body.tools[0].type, 'web_search')
  assert.equal(body.store, false)
  assert.doesNotMatch(String(init?.body), /on leave|Maya|cursor is fixed/)
  const ready = (await commands.execute('demo', viewer)).state.tasks?.[0]
  assert.equal(ready?.id, task.id)
  assert.equal(ready.status, 'completed')
  assert.deepEqual(ready.sources, [source])

  t.mock.timers.tick(1250)
  // Wait for the poll transaction to release the single in-memory connection.
  await db.tx((q) => q('SELECT 1'))
  const update = JSON.stringify(events().at(-1))
  assert.ok(
    update.includes(task.id) &&
      update.includes(answer) &&
      update.includes('readyTaskIds'),
  )
  t.mock.timers.tick(1000)
  assert.equal(generations().length, 1)
  await onEvent({ type: 'output_audio_buffer.stopped', response_id: 'lookup' })
  t.mock.timers.tick(599)
  assert.equal(generations().length, 1)
  t.mock.timers.tick(1)
  assert.equal(generations().length, 2)
  assert.ok(JSON.stringify(generations()[1]).includes(task.id))
  await onEvent({ type: 'response.created', response: { id: 'report' } })
  await onEvent({
    type: 'response.done',
    response: {
      id: 'report',
      status: 'completed',
      usage,
      output: [{ type: 'message' }],
    },
  })
  await onEvent({ type: 'output_audio_buffer.stopped', response_id: 'report' })
  await commands.endCall('demo', viewer, call.id)
  await commands.close()
  assert.equal(hangup.mock.callCount(), 1)
  assert.equal(summary.mock.callCount(), 1)
  const charges = await db.tx((q) => q('SELECT cost,reserved FROM spending'))
  assert.equal(charges.length, 3)
  assert.ok(
    charges.every((row) => Number(row.cost) > 0 && Number(row.reserved) === 0),
  )
})

test('a call inherits chat language and returns a deliberate switch to chat and its private recap', async (t) => {
  const db = await openDatabase('memory://')
  await migrate(db, 'TEST')
  const viewer = sampleViewer('maya', 'TEST')
  let instructions = ''
  t.mock.method(globalThis, 'fetch', async (_: unknown, init: RequestInit) => {
    instructions = JSON.parse(String(init.body)).instructions
    return receipt(
      'recap',
      JSON.stringify({
        title: 'План',
        summary: 'Обговорили план на завтра.',
        continuity: 'Уточнити пріоритети.',
        updates: [],
      }),
    )
  })
  const commands = new Commands(db, demoFunding({ OPENAI_API_KEY: 'mock' }))
  t.after(async () => {
    await commands.close()
    await db.close()
  })
  const transport = RealtimeConnection.prototype
  const open = t.mock.method(
    transport,
    'open',
    async (..._args: Parameters<typeof transport.open>) => sdp,
  )
  const sent = t.mock.method(transport, 'send', (_event: object) => {})
  t.mock.method(transport, 'hangup', async () => true)
  const { call } = await commands.execute('demo', viewer, {
    type: 'call',
    sdp,
    language: 'ru',
    requestId: randomUUID(),
  })
  assert.ok(call)
  const { onEvent } = open.mock.calls[0].arguments[4]
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const item_id of ['first', 'aside']) {
    await onEvent({ type: 'input_audio_buffer.speech_started', item_id })
    await onEvent({ type: 'input_audio_buffer.committed', item_id })
  }
  t.mock.timers.tick(200)
  t.mock.timers.reset()
  assert.match(
    JSON.stringify(sent.mock.calls),
    /likely conversation language is Russian/,
  )
  for (const [item_id, transcript] of [
    ['aside', 'Thank you!'],
    ['first', 'Перейди на українську. Що в нас заплановано на завтра?'],
  ]) {
    await onEvent({
      type: 'conversation.item.input_audio_transcription.completed',
      item_id,
      transcript,
      usage: { type: 'tokens', ...usage },
    })
  }
  const result = await commands.execute('demo', viewer, {
    type: 'end',
    id: call.id,
    requestId: randomUUID(),
  })
  assert.deepEqual(result.language, { language: 'uk' })
  await commands.close()
  assert.match(instructions, /continuity in Ukrainian/)
  assert.equal((await commands.execute('demo', viewer)).language, undefined)
})

test('a spoken restriction keeps this call private and an explicit previous-update veto withdraws the earlier grant', async (t) => {
  const { viewer, commands, open } = await mockCalls(t)
  const sent = await commands.execute('demo', viewer, {
    type: 'message',
    text: 'I am blocked.',
    requestId: randomUUID(),
  })
  assert.ok(sent.state.notes[0].sharedUntil)
  const { call } = await commands.execute('demo', viewer, {
    type: 'call',
    requestId: randomUUID(),
    sdp,
  })
  assert.ok(call)
  const { onEvent } = open.mock.calls.at(-1)!.arguments[4]
  const speak = (transcript: string) =>
    onEvent({
      type: 'conversation.item.input_audio_transcription.completed',
      item_id: randomUUID(),
      transcript,
      usage: { type: 'tokens', ...usage },
    })
  await speak('I am blocked.')
  await speak('Не згадуй про це на дейліку.')
  assert.ok((await commands.execute('demo', viewer)).state.notes[0].sharedUntil)
  await speak("Please don't share that last update with the team.")
  await commands.endCall('demo', viewer, call.id)
  await commands.close()
  const current = await commands.execute('demo', viewer)
  assert.equal(current.state.notes[0].id, sent.noteId)
  assert.equal(current.state.notes[0].sharedUntil, undefined)
  assert.ok(current.state.notes[1].sharedUntil)
  const other = await commands.execute('demo', sampleViewer('sam', 'TEST'), {
    type: 'message',
    text: 'Ask Maya about blockers',
    requestId: randomUUID(),
  })
  assert.doesNotMatch(JSON.stringify(other), /Work is blocked\./)
})
