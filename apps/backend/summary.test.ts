import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { CallSummaries, notebookVersion } from './ai/summary'
import { demoFunding } from './ai/budget'
import { callContext, recall, voiceTask } from './ai/voice-context'
import { Commands } from './commands'
import { RealtimeCalls } from './voice'
import { facts } from '../../libs/assistant/memory'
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
    text: 'synthetic text about a tentative release',
    role: 'user' as const,
    interrupted: false,
  },
]
const output = {
  title: 'Release plan',
  summary: 'Review the release on Thursday. The client still needs to confirm.',
  continuity: 'Thursday is tentative.',
}
function response(updates: string[] = [], summary = output.summary) {
  return Response.json({
    id: randomUUID(),
    status: 'completed',
    usage: { input_tokens: 150, output_tokens: 120 },
    output: [
      {
        type: 'message',
        content: [
          {
            type: 'output_text',
            text: JSON.stringify({ ...output, updates, summary }),
          },
        ],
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
  await writer.begin(allocation, v, id, turns, [], undefined)
  await writer.close()
  await writer.begin(allocation, v, id, turns, [], undefined)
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
  await writer.begin(allocation, v, second, turns, [], undefined)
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

test('invalid recap text cannot leave a paid call stuck summarizing', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const commands = new Commands(db)
  await commands.execute('a', v)
  for (const invalid of ['bad\0recap', 'bad\ud800recap']) {
    const id = randomUUID()
    const writer = new CallSummaries(db, config, async () =>
      response([], invalid),
    )
    await writer.begin(allocation, v, id, turns, [], undefined)
    await writer.close()
    const rows = await db.tx((q) => history(q, 'a', 'maya'))
    assert.equal(rows.find((row) => row.id === id)?.status, 'failed')
    const [charge] = await db.tx((q) =>
      q('SELECT reserved,cost FROM spending WHERE id=$1', ['summary/' + id]),
    )
    assert.equal(Number(charge.reserved), 0)
    assert.ok(Number(charge.cost) > 0)
  }
})

test('spoken no-memory requests veto the recap before admission, including across interruptions', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const commands = new Commands(db)
  await commands.execute('a', v)
  const transport = t.mock.fn(async () => response([facts.blocked]))
  const writer = new CallSummaries(db, config, transport)
  const work = { ...turns[1], text: 'I am blocked.' }
  for (const veto of [
    [{ ...work, seq: 2, text: 'Do not save this.' }],
    [
      { ...work, seq: 3, text: 'you to save this.' },
      { ...work, seq: 2, text: 'I don’t want…' },
    ],
    [{ ...work, seq: 2, interrupted: true, text: 'Не зберігай це.' }],
    [
      { ...work, seq: 3, text: 'remember this.' },
      { ...work, seq: 2, text: 'Never…' },
    ],
  ]) {
    await writer.begin(
      allocation,
      v,
      randomUUID(),
      [work, ...veto],
      [{ name: 'task', outcome: { accepted: true } }],
      notebookVersion([]),
    )
  }
  await writer.close()
  assert.equal(transport.mock.callCount(), 0)
  await db.tx(async (q) => {
    assert.deepEqual(await history(q, 'a', v.role), [])
    assert.deepEqual(await q('SELECT id FROM spending'), [])
  })
})

test('automatic voice updates require access, uninterrupted evidence and an unchanged notebook', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const commands = new Commands(db)
  await commands.execute('a', v)
  const notebook = () =>
    db.tx(
      async (q) => (await lockSpace(q, 'a', 'TEST', Date.now())).notes[v.role],
    )
  const version = notebookVersion(await notebook())
  const work = { ...turns[1], text: 'I am blocked.' }
  const writer = new CallSummaries(db, config, async () =>
    response([facts.blocked]),
  )
  const input = [
    { viewer: { ...v, issues: [] } },
    { veto: { ...work, seq: 2, text: 'Keep this between us.' } },
    { veto: { ...work, seq: 2, text: 'I don’t want this shared.' } },
    { veto: { ...work, seq: 2, text: 'Я не хочу розкривати цю інформацію.' } },
    { veto: { ...work, seq: 2, interrupted: true, text: 'Do not share.' } },
    { veto: { ...work, seq: 2, interrupted: true, text: '' } },
    { note: true },
    { revoked: true },
  ]
  for (const row of input) {
    const id = randomUUID()
    await writer.begin(
      allocation,
      row.viewer ?? v,
      id,
      row.veto ? [work, row.veto] : [work],
      row.note ? [{ name: 'note', outcome: { saved: true } }] : [],
      row.revoked ? undefined : version,
    )
    await writer.close()
    assert.equal(
      (await db.tx((q) => history(q, 'a', v.role))).find((h) => h.id === id)
        ?.status,
      'ready',
    )
    assert.equal(notebookVersion(await notebook()), version)
  }
  // With no veto only the evidence-backed update may leave the private call.
  const approved = randomUUID()
  await writer.begin(allocation, v, approved, [work], [], version)
  await writer.close()
  const notes = await notebook()
  assert.equal(notes[0].id, approved)
  assert.equal(notes[0].automatic, true)
  assert.deepEqual(notes[0].preview, [facts.blocked])
  // The owner withdrew a grant mid-call. An older provider answer cannot reopen it.
  await commands.execute('a', v, {
    type: 'withdraw',
    id: approved,
    requestId: randomUUID(),
  })
  const withdrawn = await notebook()
  await writer.begin(
    allocation,
    v,
    randomUUID(),
    [work],
    [],
    notebookVersion(notes),
  )
  await writer.close()
  assert.deepEqual(await notebook(), withdrawn)
})

test('only the last spoken correction can authorize a shared handoff, even when transcription finishes out of order', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const commands = new Commands(db)
  await commands.execute('a', v)
  const writer = new CallSummaries(db, config, async () =>
    response([
      facts.stable,
      facts.fixed,
      facts.moving,
      facts.blocked,
      facts.done,
    ]),
  )
  const heard = (seq: number, text: string) => ({ ...turns[1], seq, text })
  await writer.begin(
    allocation,
    v,
    randomUUID(),
    [
      heard(3, 'Correction, the pagination cursor will change.'),
      heard(4, 'I am blocked.'),
      heard(2, 'The task is complete.'),
      heard(1, 'The response format and cursor are stable.'),
    ],
    [],
    notebookVersion(
      await db.tx(
        async (q) =>
          (await lockSpace(q, 'a', 'TEST', Date.now())).notes[v.role],
      ),
    ),
  )
  await writer.close()
  const { state } = await commands.execute('a', v)
  assert.deepEqual(state.notes[0].preview, [
    facts.stable,
    facts.moving,
    facts.blocked,
  ])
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

test('a follow-up veto while a call summary is in flight prevents a first automatic grant', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const commands = new Commands(db)
  const caller = { ...v, mode: 'LIVE' as const }
  const initial = (await commands.execute('a', caller)).state.notes
  assert.deepEqual(initial, [])
  const writer = new CallSummaries(db, config, async () => {
    await commands.execute('a', caller, {
      type: 'message',
      text: 'Do not share that last update.',
      requestId: randomUUID(),
    })
    return response([facts.blocked])
  })
  await writer.begin(
    allocation,
    caller,
    randomUUID(),
    [{ ...turns[1], text: 'I am blocked.' }],
    [],
    notebookVersion(initial),
  )
  await writer.close()
  const state = (await commands.execute('a', caller)).state
  assert.ok(!state.notes.some((note) => note.preview.includes(facts.blocked)))
  assert.equal(state.history?.[0].status, 'ready')
})

test('the post-call grant keeps the original project boundary after speech is condensed', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'LIVE')
  const caller = { ...v, mode: 'LIVE' as const }
  const commands = new Commands(db)
  const read = async (space: string) =>
    (await commands.execute(space, caller, undefined, 'maya', 'verified')).state
  const initial = await read(allocation.space)
  const availability = 'Unavailable on Friday.'
  const writer = new CallSummaries(db, config, async () =>
    response([availability]),
  )
  await writer.begin(
    allocation,
    caller,
    randomUUID(),
    [
      { ...turns[1], seq: 1, text: 'I am away Friday.' },
      { ...turns[1], seq: 2, text: 'Only in this project.' },
    ],
    [],
    notebookVersion(initial.notes),
  )
  await writer.close()
  const source = await read(allocation.space)
  assert.deepEqual(source.preparation?.facts, [availability])
  assert.equal(source.notes[0].projectOnly, true)
  const other = await read('other')
  assert.deepEqual(other.context?.personal, [])
  assert.deepEqual(other.preparation?.facts, [])
})
