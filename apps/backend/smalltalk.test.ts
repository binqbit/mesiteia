import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { sampleViewer, type Viewer } from '../../libs/assistant/standup'
import { migrate, openDatabase } from '../../libs/database/store'
import { demoFunding } from '../../libs/jobs/budget'
import { Commands } from './commands'

const privateViewer: Viewer = {
  role: 'maya',
  names: { maya: 'You' },
  mode: 'LIVE',
  privateOnly: true,
  project: 'Private',
  issues: [],
}
const team = sampleViewer('maya', 'TEST')

test('ordinary questions, creative requests and short follow-ups reach the conversation', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'TEST')
  const config = demoFunding({ OPENAI_API_KEY: 'mock', OPENAI_VOICE: 'false' })!
  const reply = 'Mock conversational reply.'
  let requests = 0
  const commands = new Commands(db, config, async () => {
    requests++
    return Response.json({
      id: randomUUID(),
      status: 'completed',
      usage: { input_tokens: 100, output_tokens: 20 },
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                reply,
                note: null,
                memory: null,
                updates: [],
              }),
            },
          ],
        },
      ],
    })
  })
  const say = (v: Viewer, text: string) =>
    commands.execute(v.project, v, {
      type: 'message',
      requestId: randomUUID(),
      text,
      useOpenAI: true,
    })
  for (const text of [
    'Що ти можеш розповісти про Львів?',
    'Что ты можешь сказать о музыке?',
    'What can you tell me about jazz?',
    'What do you know about cats?',
    'Share a funny story.',
    'Can we write a weekly summary together?',
    'Напиши історію про кота',
    'Скажи як у тебе справи?',
    'Tell a joke about work',
    'Tell me, what do you know about the sea?',
  ]) {
    for (const v of [team, privateViewer]) {
      const result = await say(v, text)
      assert.equal(result.reply, reply, text)
      assert.equal(result.noteId, undefined)
      assert.equal(result.exchangeId, undefined)
    }
  }
  const first = await say(privateViewer, 'When should I call?')
  assert.ok(first.continuation)
  for (const text of [
    'Today',
    'Сьогодні',
    'Цей тиждень',
    'Вчера',
    'На чому ми зупинились?',
    'Where was I?',
    'What did I say?',
    'Where did we leave off?',
  ]) {
    const result = await commands.execute(
      privateViewer.project,
      privateViewer,
      {
        type: 'message',
        requestId: randomUUID(),
        text,
        useOpenAI: true,
        previous: {
          question: 'When should I call?',
          answer: reply,
          context: first.continuation,
        },
      },
    )
    assert.equal(result.reply, reply, text)
  }
  const before = requests
  for (const text of [
    'What can I share?',
    'What can you tell the team?',
    'Що ти можеш розповісти іншим?',
    'Что ты можешь сказать команде?',
    'Share this update',
  ]) {
    assert.match(
      (await say(privateViewer, text)).reply!,
      /private|приватний|приватный/,
    )
  }
  await say(privateViewer, 'Show me my weekly summary')
  await say(team, 'Ask Sam about the adapter')
  await say(team, 'Tell Sam I accepted the task')
  assert.equal(requests, before)
})
