import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { Commands } from './commands'
import { demoFunding } from './ai/budget'
import { migrate, openDatabase } from '../../libs/database/store'
import { releaseCandidates } from '../../libs/assistant/disclosure'
import { sampleViewer } from '../../libs/assistant/standup'
import { facts } from '../../libs/assistant/memory'
import { Queue } from '../../libs/jobs/queue'

const alex = { ...sampleViewer('maya'), mode: 'LIVE' as const }
const dana = { ...sampleViewer('sam'), mode: 'LIVE' as const }
const config = demoFunding({ OPENAI_API_KEY: 'mock', OPENAI_VOICE: 'false' })!
const say = (text: string, useOpenAI = false) => ({
  type: 'message' as const,
  text,
  useOpenAI,
  requestId: randomUUID(),
})

function proposed() {
  return Response.json({
    id: randomUUID(),
    status: 'completed',
    usage: { input_tokens: 100, output_tokens: 80 },
    output: [
      {
        type: 'message',
        content: [
          {
            type: 'output_text',
            text: JSON.stringify({
              reply: 'Understood.',
              note: 'The task is blocked.',
              updates: [facts.blocked],
            }),
          },
        ],
      },
    ],
  })
}

test('a same-message veto beats a model proposal and survives the entire standup', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const commands = new Commands(db, config, async () => proposed())
  const recipient = async () =>
    commands.execute('alpha', dana, say('Ask Maya about blockers'))
  for (const text of [
    "I am blocked. Don't pass this on.",
    'I am blocked. Keep that out of the stand-up.',
    'Please leave this out of the daily. I am blocked.',
    'I am blocked. I don’t want this information included in standup.',
    'I am blocked. Never bring it up.',
    'У мене є блокер. Не згадуй про це на дейліку.',
    'У мене є блокер. Не винось це на стендап.',
    'У мене є блокер. Нікому нічого не кажи.',
    'У мене є блокер. Не сообщай об этом команде.',
  ]) {
    assert.deepEqual(
      releaseCandidates(alex.role, text, [facts.blocked]),
      [],
      text,
    )
    for (const paid of [false, true]) {
      const result = await commands.execute('alpha', alex, say(text, paid))
      assert.deepEqual(result.state.preparation?.facts, [], text)
      assert.ok(!result.state.notes.some((n) => n.sharedUntil), text)
    }
  }
  const pending = await commands.execute('alpha', dana, {
    type: 'standup',
    requestId: randomUUID(),
  })
  await new Queue(db, 'TEST').consume(pending.state.standups[0].id, Date.now())
  const seen = await recipient()
  assert.equal(seen.state.standups[0].status, 'ready')
  assert.doesNotMatch(
    JSON.stringify(seen),
    /Work is blocked\.|The task is blocked\./,
  )
})

test('a follow-up veto revokes the last update, including in a previously answered thread', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const commands = new Commands(db, config, async () => {
    throw Error('Veto should be handled locally')
  })
  for (const text of [
    "Please don't share that last update with the team.",
    'Не згадуй про це на дейліку.',
  ]) {
    const space = randomUUID()
    await commands.execute(space, alex, say('The cursor is fixed.'))
    const update = await commands.execute(space, alex, say('I am blocked.'))
    const peer = await commands.execute(
      space,
      dana,
      say('Ask Maya about blockers'),
    )
    assert.match(peer.reply!, /blocked/)
    const pending = await commands.execute(space, dana, {
      type: 'standup',
      requestId: randomUUID(),
    })
    await new Queue(db, 'TEST').consume(
      pending.state.standups[0].id,
      Date.now(),
    )
    const veto = say(text, true)
    const result = await commands.execute(space, alex, veto)
    assert.deepEqual(result.state.preparation?.facts, [facts.fixed])
    assert.equal(result.state.notes[0].id, update.noteId)
    assert.equal(result.state.notes[0].sharedUntil, undefined)
    const repeat = await commands.execute(space, alex, veto)
    assert.deepEqual(repeat.state.preparation?.facts, [facts.fixed])
    const seen = await commands.execute(space, dana)
    assert.equal(seen.state.standups[0].status, 'outdated')
    assert.doesNotMatch(JSON.stringify(seen), /Work is blocked\./)
    const all = await commands.execute(
      space,
      alex,
      say('Stop sharing all my updates.'),
    )
    assert.deepEqual(all.state.preparation?.facts, [])
    assert.equal(all.state.notes.length, 2)
  }
})

test('a delayed response cannot publish a vetoed first update', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const commands = new Commands(db, config, async () => {
    await commands.execute(
      'race',
      alex,
      say('Please do not share that last update.'),
    )
    return proposed()
  })
  const result = await commands.execute(
    'race',
    alex,
    say('I am blocked.', true),
  )
  assert.deepEqual(result.state.notes, [])
  assert.deepEqual(result.state.preparation?.facts, [])
  assert.match(result.reply!, /context changed/)
})
