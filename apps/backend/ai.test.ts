import test from 'node:test'
import assert from 'node:assert/strict'
import { createNote } from '../../libs/assistant/memory'
import {
  lockSpace,
  migrate,
  openDatabase,
  persist,
} from '../../libs/database/store'
import { newSpace, sampleViewer } from '../../libs/assistant/standup'
import { view, Refusal } from '../../libs/assistant/workspace'
import {
  demoFunding,
  funding,
  balance,
  reserve,
  meter,
  settle,
} from './ai/budget'
import { prepareText, textCost, requestText } from './ai/text'

const config = funding({
  OPENAI_API_KEY: 'test-only',
  OPENAI_CHAT: 'true',
  OPENAI_PERSON_USD: '1',
  OPENAI_DAILY_USD: '1.50',
  OPENAI_STANDUP_USD: '0.25',
  OPENAI_FUND_USD: '2',
})!
test('only explicit, funded AI may run', () => {
  assert.equal(funding({ OPENAI_API_KEY: 'ignored' }), undefined)
  assert.throws(() => funding({ OPENAI_CHAT: 'true' }))
  assert.equal(textCost(1000, 1000, 500), 4913)
})
test('the personal allowance, reserve, open holds and provider event deduplication are independent', async () => {
  const db = await openDatabase('memory://')
  try {
    await migrate(db, 'TEST')
    await db.tx(async (q) => {
      const a = { space: 'test', owner: 'maya' as const, id: '1' }
      const now = Date.now()
      const available = () => balance(q, config, a.owner, now)
      assert.equal(await available(), 1000000)
      await reserve(q, a, now, await available(), 850000)
      assert.equal(await available(), 150000)
      await assert.rejects(
        reserve(q, { ...a, id: '2' }, now, await available(), 150001),
        Refusal,
      )
      await meter(q, a, 'resp1', 400000)
      await meter(q, a, 'resp1', 400000)
      assert.equal(await available(), 150000)
      await settle(q, a)
      assert.equal(await available(), 600000)
      assert.equal(await balance(q, config, 'sam', now), 850000)
      assert.equal(await balance(q, config, a.owner, now + 86400000), 1000000)
    })
  } finally {
    await db.close()
  }
})
test('text adapter sends only the current owner view and validates a billable result', async () => {
  const now = Date.now(),
    state = view(newSpace(now, 'TEST'), sampleViewer('maya'), now)
  const request = prepareText(
    state,
    { type: 'message', text: 'Please remember I am away on Friday.' },
    false,
  )
  assert.doesNotMatch(request.body, /shortcut/)
  assert.equal(JSON.parse(request.body).store, false)
  const data = await requestText('test-only', request.body, async () =>
    Response.json({
      id: 'r1',
      status: 'completed',
      usage: { input_tokens: 1000, output_tokens: 100 },
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                reply: 'Understood.',
                note: 'Away Friday.',
              }),
            },
          ],
        },
      ],
    }),
  )
  assert.equal(data.cost, 1200)
  assert.equal(data.turn?.note, 'Away Friday.')
  assert.ok(request.reserve > data.cost)
  await assert.rejects(
    requestText(
      'test-only',
      request.body,
      async () => new Response(null, { status: 429 }),
    ),
    /limit/,
  )
})

import { Commands } from './commands'
import { parseCommand } from './validation'

test('the standalone demo enables both assistant channels with a key and honors explicit overrides', async () => {
  const env = { OPENAI_API_KEY: 'test-only' }
  const preset = demoFunding(env)!
  assert.equal(demoFunding({}), undefined)
  assert.equal(
    demoFunding({ ...env, OPENAI_VOICE: 'false', OPENAI_CHAT: 'false' }),
    undefined,
  )
  assert.equal(demoFunding({ ...env, OPENAI_CHAT: 'false' })?.chat, false)
  assert.throws(() => demoFunding({ ...env, OPENAI_DAILY_USD: '0' }))
  assert.equal(preset.voice, true)
  assert.equal(preset.chat, true)
  assert.equal(preset.fund, 2000000)
  assert.equal(preset.standup, 250000)

  const db = await openDatabase('memory://')
  try {
    await migrate(db, 'DEMO')
    const commands = new Commands(db, preset, async () => {
      throw new Error('No external requests expected')
    })
    const v = sampleViewer('maya', 'DEMO')
    const { state } = await commands.execute('demo', v)
    assert.equal(state.realtime, true)
    assert.equal(state.openai, true)
    assert.equal(state.voiceBudgetLow, undefined)
    assert.equal(JSON.stringify(state).includes(env.OPENAI_API_KEY), false)
    const [reserved] = await db.tx((q) =>
      q('SELECT COUNT(*) AS count FROM spending'),
    )
    assert.equal(Number(reserved.count), 0)
    await commands.close()

    const limited = new Commands(
      db,
      demoFunding({ ...env, OPENAI_PERSON_USD: '1' }),
    )
    const low = await limited.execute('demo', v)
    assert.equal(low.state.realtime, false)
    assert.equal(low.state.voiceBudgetLow, true)
    await limited.close()

    const short = new Commands(
      db,
      demoFunding({ ...env, OPENAI_PERSON_USD: '0.005' }),
    )
    const warning = await short.execute('demo', v)
    assert.equal(warning.state.allowanceLow, true)
    assert.equal(warning.state.notice, undefined)
    await short.close()
  } finally {
    await db.close()
  }
})

test('the AI runs outside the transaction, deduplicates requests and cannot restore forgotten context', async () => {
  const db = await openDatabase('memory://')
  try {
    await migrate(db, 'TEST')
    const v = sampleViewer('maya', 'TEST')
    let invoked = 0
    const ask = parseCommand({
      useOpenAI: true,
      type: 'message',
      requestId: crypto.randomUUID(),
      text: 'Remember that I am away Friday.',
    })
    const commands = new Commands(db, config, async () => {
      invoked++
      if (invoked === 2) {
        const current = (await commands.execute('demo', v)).state.notes[0]
        await commands.execute(
          'demo',
          v,
          parseCommand({
            type: 'forget',
            id: current.id,
            requestId: crypto.randomUUID(),
          }),
        )
      }
      return Response.json({
        id: 'res' + invoked,
        status: 'completed',
        usage: { input_tokens: 300, output_tokens: 50 },
        output: [
          {
            type: 'message',
            content: [
              {
                type: 'output_text',
                text: JSON.stringify({
                  reply: 'Got it.',
                  note: 'Away on Friday.',
                }),
              },
            ],
          },
        ],
      })
    })
    const result = await commands.execute('demo', v, ask)
    assert.ok(result.noteId)
    assert.equal(result.state.notes[0].text, 'Away on Friday.')
    assert.equal(result.state.notes[0].sharedUntil, undefined)
    assert.equal((await commands.execute('demo', v, ask)).state.notes.length, 2)
    assert.equal(invoked, 1)
    const stale = await commands.execute('demo', v, {
      ...ask,
      requestId: crypto.randomUUID(),
    })
    assert.equal(invoked, 2)
    assert.match(stale.reply!, /context changed/)
    assert.equal(stale.state.notes.length, 1)
  } finally {
    await db.close()
  }
})

test('a full notebook cannot roll back a confirmed charge or bill the retry', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const v = sampleViewer('maya', 'TEST')
  await db.tx(async (q) => {
    const now = Date.now()
    const s = await lockSpace(q, 'demo', 'TEST', now)
    s.notes.maya = Array.from({ length: 500 }, (_, index) =>
      createNote('Note ' + index, v.role, now),
    )
    await persist(q, 'demo', s)
  })
  let calls = 0
  const commands = new Commands(db, config, async () => {
    calls++
    return Response.json({
      id: 'paid',
      status: 'completed',
      usage: { input_tokens: 300, output_tokens: 50 },
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                reply: 'Understood.',
                note: 'Away on Friday.',
              }),
            },
          ],
        },
      ],
    })
  })
  const ask = parseCommand({
    useOpenAI: true,
    type: 'message',
    requestId: crypto.randomUUID(),
    text: 'Remember that I am away Friday.',
  })
  await assert.rejects(commands.execute('demo', v, ask), /500 notes/)
  const retry = await commands.execute('demo', v, ask)
  assert.equal(retry.state.notes.length, 500)
  assert.equal(calls, 1)
  const [charge] = await db.tx((q) => q('SELECT cost,reserved FROM spending'))
  assert.equal(Number(charge.cost), textCost(300, 50))
  assert.equal(Number(charge.reserved), 0)
})

test('local messages cannot silently become paid and explicit rejections release their hold', async () => {
  const db = await openDatabase('memory://')
  try {
    await migrate(db, 'TEST')
    let calls = 0
    const v = sampleViewer('maya', 'TEST')
    const commands = new Commands(db, config, async () => {
      calls++
      return new Response(null, { status: 429 })
    })
    const ask = () =>
      parseCommand({
        type: 'message',
        useOpenAI: true,
        text: 'How should I prepare?',
        requestId: crypto.randomUUID(),
      })
    await commands.execute(
      'old',
      v,
      parseCommand({
        type: 'message',
        text: 'What should I work on?',
        requestId: crypto.randomUUID(),
      }),
    )
    assert.equal(calls, 0)
    await assert.rejects(commands.execute('old', v, ask()), /limit/)
    assert.equal(calls, 1)
    assert.equal(
      (await commands.execute('old', v)).state.allowance,
      'Est. $1.000 left · daily reset 00:00 UTC',
    )
    const outage = new Commands(db, config, async () => {
      throw Error('timeout')
    })
    await assert.rejects(outage.execute('old', v, ask()), /response/)
    const balanceBefore = (await outage.execute('old', v)).state.allowance
    assert.match(balanceBefore!, /0\.99/)
    assert.equal(
      (await outage.execute('rebound', v)).state.allowance,
      balanceBefore,
    )
  } finally {
    await db.close()
  }
})

test('only current private context can carry a previous typed exchange', async () => {
  const { contextVersion } = await import('./ai/turn.js')
  const now = Date.now()
  const state = view(newSpace(now, 'TEST'), sampleViewer('maya'), now)
  const context = contextVersion('demo', state)
  const previous = {
    context,
    question: 'Where should I start?',
    answer: 'Unique previous answer.',
  }
  const request = { type: 'message', text: 'Why?', previous } as const
  assert.match(
    prepareText(state, request, false, context).body,
    /Unique previous/,
  )
  for (const key of [
    contextVersion('new', state),
    contextVersion('demo', { ...state, notes: [] }),
  ]) {
    assert.doesNotMatch(
      prepareText(state, request, false, key).body,
      /Unique previous/,
    )
  }
  assert.doesNotMatch(
    prepareText(state, { ...request, source: 'voice' }, false, context).body,
    /Unique previous/,
  )
})

test('a private topic carries choices through follow-ups without becoming a note, shared fact or stored memory', async (t) => {
  const db = await openDatabase('memory://')
  await migrate(db, 'LIVE')
  t.after(() => db.close())
  const privateViewer = {
    role: 'maya' as const,
    mode: 'LIVE' as const,
    project: 'Private',
    names: { maya: 'You' },
    issues: [],
    privateOnly: true as const,
  }
  const topic =
    'Обговорюємо відпочинок на вихідних. Варіанти по порядку — гори або море.'
  const inputs: Array<{ previous?: { topic?: string } }> = []
  const commands = new Commands(db, config, async (_, init) => {
    const body = JSON.parse(String(init?.body))
    assert.equal(body.store, false)
    assert.doesNotMatch(body.instructions, /Decide for the owner|# Project/)
    const schema = body.text.format.schema
    assert.equal(schema.properties.updates, undefined)
    assert.ok(schema.required.includes('topic'))
    inputs.push(JSON.parse(body.input))
    return Response.json({
      id: crypto.randomUUID(),
      status: 'completed',
      usage: { input_tokens: 100, output_tokens: 20 },
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                reply: 'Що тобі ближче?',
                note: null,
                memory: null,
                topic,
              }),
            },
          ],
        },
      ],
    })
  })
  const send = (text: string, rest: object = {}) =>
    commands.execute(
      'private',
      privateViewer,
      parseCommand({
        type: 'message',
        source: 'chat',
        requestId: crypto.randomUUID(),
        useOpenAI: true,
        text,
        ...rest,
      }),
    )
  const result = await send('Гори чи море на вихідні?')
  assert.equal(result.topic, topic)
  assert.ok(result.continuation)
  assert.doesNotMatch(JSON.stringify(result.state), /відпочинок/)
  assert.deepEqual(result.state.notes, [])
  const previous = {
    topic,
    context: result.continuation,
    question: 'Не знаю.',
    answer: result.reply,
  }
  const next = await send('Мабуть, другий варіант.', { previous })
  assert.equal(inputs[1].previous?.topic, topic)
  assert.deepEqual(next.state.context?.chat, [])
  const file = await send('Поясни текст.', { previous, excerpt: 'File text' })
  assert.equal(inputs[2].previous, undefined)
  assert.equal(file.topic, undefined)
  assert.equal(file.continuation, undefined)
  await send('Уточни.', { previous: { ...previous, context: '0'.repeat(64) } })
  assert.equal(inputs[3].previous, undefined)
  const declined = await send('Do not remember this conversation.', {
    previous,
  })
  assert.equal(declined.continuation, undefined)
  assert.equal(declined.topic, undefined)
  assert.throws(() =>
    parseCommand({
      type: 'message',
      requestId: crypto.randomUUID(),
      text: 'One more',
      previous: { ...previous, topic: 'x'.repeat(401) },
    }),
  )
})
