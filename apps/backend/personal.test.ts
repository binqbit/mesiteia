import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { createNote } from '../../libs/assistant/memory'
import { sampleViewer } from '../../libs/assistant/standup'
import { personalDetail, personalMemories } from '../../libs/database/personal'
import { lockSpace, openDatabase, migrate } from '../../libs/database/store'
import { Commands } from './commands'
import { callContext } from './ai/voice-context'
import { Queue } from '../../libs/jobs/queue'

test('personal continuity accepts only bounded preference clauses and temporary availability', () => {
  const pick = (text: string) => personalDetail(createNote(text, 'maya', 0))
  for (const item of [
    'I am blocked.',
    'I prefer short answers. The wireframe for PRO-101 is private.',
    'I prefer meetings. Keep it here.',
    'Is it true? I prefer meetings.',
    'Alex is unavailable on Monday.',
    'I prefer a different client for APP-123.',
    'I prefer the new setup. Only in this project.',
    'My name is test@example.invalid',
    'I prefer reviews. Do not save this.',
    'I prefer project names in comments.',
    'I prefer the new workflow for DOC-64',
    'I prefer early calls, I am away Monday for surgery.',
    'I usually work from home because of treatment.',
    'Я зазвичай працюю вранці через лікування.',
    'I prefer short calls. Keep this within this workspace.',
    'I prefer mornings. Never use this in another project.',
    'I prefer mornings. Do not bring this across workspaces.',
    'Я зазвичай працюю вранці. Не використовуй це в інших проєктах.',
  ])
    assert.equal(pick(item), undefined, item)
  assert.deepEqual(pick('I am away on Monday for a personal trip.'), {
    detail: 'Unavailable on Monday.',
    expires: 604800000,
  })
  assert.deepEqual(pick('Я зазвичай працюю вранці. Інша інформація.'), {
    detail: 'Я зазвичай працюю вранці',
  })
})

test('a change of project and role preserves private continuity without adding evidence to standup or answers', async (t) => {
  const db = await openDatabase('memory://')
  t.after(() => db.close())
  await migrate(db, 'LIVE')
  const commands = new Commands(db)
  const here = { ...sampleViewer('maya'), mode: 'LIVE' as const }
  const there = {
    ...sampleViewer('sam'),
    mode: 'LIVE' as const,
    project: 'Another',
  }
  const write = (text: string, id?: string) =>
    commands.execute(
      'alpha',
      here,
      { type: 'save', id, text, requestId: randomUUID() },
      'payer',
      'verified',
    )
  const restricted = await write(
    'I prefer evening calls. Keep this within this workspace.',
  )
  const edited = await write('I prefer evening calls.', restricted.noteId)
  assert.equal(edited.state.notes[0].projectOnly, true)
  assert.deepEqual(edited.state.context?.personal, [])
  const first = await write(
    'I prefer short answers. The wireframe for PRO-101 is still missing.',
  )
  await write('I am unavailable on Monday for a family trip.')
  const next = await commands.execute(
    'bravo',
    there,
    undefined,
    'payer',
    'verified',
  )
  assert.match(JSON.stringify(next.state.context?.personal), /short answers/)
  assert.match(
    JSON.stringify(next.state.context?.personal),
    /Unavailable on Monday/,
  )
  assert.doesNotMatch(JSON.stringify(next), /wireframe|family trip|PRO-101/)
  const call = await db.tx(async (q) =>
    callContext(
      q,
      'bravo',
      there,
      await lockSpace(q, 'bravo', 'LIVE', Date.now()),
    ),
  )
  assert.match(call.context, /short answers/)
  assert.doesNotMatch(call.context, /wireframe|family trip|PRO-101/)
  const ask = await commands.execute(
    'bravo',
    here,
    {
      type: 'colleague',
      request: { intent: 'ask', recipient: 'Sam', topic: 'availability' },
      requestId: randomUUID(),
    },
    'other',
    'other',
  )
  assert.doesNotMatch(JSON.stringify(ask), /short answers|Monday/)
  const m = await commands.execute(
    'bravo',
    there,
    { type: 'standup', requestId: randomUUID() },
    'payer',
    'verified',
  )
  await new Queue(db, 'LIVE').consume(m.state.standups[0].id, Date.now())
  const colleague = await commands.execute(
    'bravo',
    here,
    undefined,
    'other',
    'other',
  )
  assert.equal(colleague.state.standups[0].status, 'ready')
  assert.doesNotMatch(
    JSON.stringify(colleague),
    /short answers|Monday|family trip/,
  )
  const changed = await write('I prefer detailed answers.', first.noteId)
  const updated = await commands.execute(
    'bravo',
    there,
    undefined,
    'payer',
    'verified',
  )
  assert.match(JSON.stringify(updated), /detailed answers/)
  assert.doesNotMatch(JSON.stringify(updated), /short answers/)
  await commands.execute(
    'alpha',
    here,
    { type: 'forget', id: changed.noteId!, requestId: randomUUID() },
    'payer',
    'verified',
  )
  const remaining = await db.tx((q) =>
    personalMemories(q, 'verified', Date.now() + 8 * 86400000),
  )
  assert.deepEqual(remaining, [])
  await assert.rejects(
    commands.execute('bravo', there, undefined, 'payer', 'imposter'),
    /unavailable/,
  )
})
