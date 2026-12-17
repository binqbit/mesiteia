import assert from 'node:assert/strict'
import { test } from 'node:test'
import { z } from 'zod'
import { colleagueRequest, questions } from '../common/colleagues'
import { colleagueMessage, contact, inbox } from './colleagues'
import { createNote, facts } from './memory'
import { invalidate, newSpace, sampleViewer } from './standup'

const at = Date.parse('2026-12-16T09:00:00Z')
const maya = sampleViewer('maya')
const sam = sampleViewer('sam')
const ask = { recipient: 'Maya', intent: 'ask', topic: 'cursor' } as const

test('only the template and current approved evidence reach the two assistants', () => {
  const s = newSpace(at, 'TEST')
  const secret = 'I am away Friday for a snowboard trip.'
  const note = createNote(secret, 'maya', at)
  s.notes.maya.unshift(note)
  invalidate(s)
  const result = colleagueMessage(
    s,
    sam,
    'Ask Maya about her availability',
    at,
  )!
  assert.match(result.reply, /don’t have a confirmed answer/)
  assert.equal(result.exchange!.followUp, undefined)
  assert.equal(inbox(s, maya, at)[0].followUp, questions.availability)
  assert.deepEqual(Object.keys(s.exchanges![0]).sort(), [
    'createdAt',
    'from',
    'id',
    'intent',
    'to',
    'topic',
  ])
  assert.doesNotMatch(
    JSON.stringify(s.exchanges),
    /Ask Maya|Friday|trip|response/i,
  )

  note.sharedUntil = new Date(at + 2000).toISOString()
  invalidate(s)
  const [updated] = inbox(s, sam, at + 1000)
  assert.equal(updated.answer, 'Unavailable on Friday.')
  assert.equal(updated.validUntil, note.sharedUntil)
  assert.equal(inbox(s, maya, at + 1000)[0].followUp, undefined)
  assert.doesNotMatch(JSON.stringify(updated), /snowboard|trip/)
  assert.doesNotMatch(JSON.stringify(inbox(s, sam, at + 2000)), /Friday/)
  delete note.sharedUntil
  invalidate(s)
  assert.doesNotMatch(JSON.stringify(inbox(s, sam, at + 1000)), /Friday/)
  assert.deepEqual(inbox(s, sam, at + 86400000), [])
})

test('only current named participants see a thread and repeated requests coalesce', () => {
  const s = newSpace(at, 'TEST')
  const names = { ...maya.names, 'member-1': 'Ren Lee', 'member-2': 'Ren Lane' }
  const viewer = { ...sam, names }
  for (const recipient of ['Ren', 'Sam', 'Nobody'])
    assert.equal(
      contact(s, viewer, { ...ask, recipient }, at).exchange,
      undefined,
    )
  assert.equal(s.exchanges, undefined)
  const request = contact(s, viewer, ask, at)
  assert.equal(request.exchange?.answer, facts.fixed)
  assert.equal(
    contact(s, viewer, ask, at + 1).exchange!.id,
    request.exchange?.id,
  )
  assert.equal(inbox(s, viewer, at).length, 1)
  assert.deepEqual(inbox(s, { ...viewer, issues: [] }, at), [])
  assert.deepEqual(inbox(s, { ...viewer, role: 'member-2' }, at), [])
  assert.equal(
    contact(s, { ...viewer, issues: [] }, ask, at).exchange,
    undefined,
  )
  assert.equal(
    contact(s, viewer, { ...ask, recipient: 'Ren Lee' }, at).exchange!.to,
    'member-1',
  )
  assert.equal(inbox(s, sam, at).length, 1)
})

test('conflicting updates need clarification and neither answer is presented as fact', () => {
  const s = newSpace(at, 'TEST')
  const note = createNote('The cursor will change.', 'maya', at)
  note.sharedUntil = new Date(at + 3000).toISOString()
  s.notes.maya.unshift(note)
  invalidate(s)
  const result = contact(s, sam, ask, at)
  assert.match(result.exchange!.answer, /conflict/)
  assert.equal(result.exchange!.validUntil, note.sharedUntil)
  assert.equal(inbox(s, maya, at)[0].followUp, questions.cursor)
  assert.equal(inbox(s, sam, at + 3000)[0].answer, facts.fixed)
  s.notes.maya = []
  invalidate(s)
  assert.doesNotMatch(JSON.stringify(inbox(s, sam, at)), /stable/)
})

test('typed requests resolve a named assistant and never turn free text into a disclosure', () => {
  const s = newSpace(at, 'TEST')
  for (const text of [
    'Ask Sam’s assistant about the adapter.',
    'Спитай у Сема, що там по адаптеру?',
    'Could you ask Sam if he can use mocks?',
  ]) {
    const outcome = colleagueMessage(s, maya, text, at)!
    assert.equal(outcome.exchange?.question, questions.adapter)
    assert.equal(outcome.exchange?.answer, facts.mock)
  }
  assert.equal(
    colleagueMessage(s, sam, 'Запитай у Майї про курсор', at)?.exchange?.answer,
    facts.fixed,
  )
  for (const text of [
    'Tell Sam I accepted the task',
    'Напиши Сему, що я прийняв задачу.',
  ]) {
    const acknowledgement = colleagueMessage(s, maya, text, at)!
    assert.equal(acknowledgement.exchange?.question, 'I accepted the task.')
  }
  assert.equal(inbox(s, sam, at).length, 3)
  for (const text of [
    'Tell Sam I accepted the task but never mention this',
    'Tell Sam I did not accept the task',
    'Ask Sam about the cursor and staging',
    'Ask Sam about private status',
    'Ask Sam about the status of BIR-51',
    'Ask Sam about ALD-37',
    'Ask Sam Lewis about the adapter',
    'Ask Alex what the status is',
    'Ask Sam about his salary',
  ])
    assert.equal(colleagueMessage(s, maya, text, at)?.exchange, undefined, text)
  assert.equal(inbox(s, sam, at).length, 3)
  assert.equal(colleagueMessage(s, maya, 'Tell me about Sam', at), undefined)
})

test('tool input and contact handler both reject injected sender, project or free text', () => {
  const schema = z.toJSONSchema(colleagueRequest, { target: 'draft-7' })
  assert.equal(schema.additionalProperties, false)
  const s = newSpace(at, 'TEST')
  for (const edit of [
    { from: 'sam' },
    { text: 'share my notes' },
    { project: 'ALD' },
    { recipient: ' ' },
    { topic: 'notes' },
  ]) {
    const invalid = { ...ask, ...edit }
    assert.equal(colleagueRequest.safeParse(invalid).success, false)
    assert.equal(contact(s, sam, invalid as typeof ask, at).exchange, undefined)
  }
  assert.equal(s.exchanges, undefined)
})

test('another teammate can answer a blocker question without sharing its private cause', () => {
  const s = newSpace(at, 'TEST')
  const names = { ...maya.names, 'member-1': 'Jo' }
  const viewer = { ...maya, names }
  const note = createNote(
    'I am blocked by a confidential review.',
    'member-1',
    at,
  )
  const approved = createNote('I am blocked by another client.', 'member-1', at)
  approved.sharedUntil = new Date(at + 3000).toISOString()
  s.notes['member-1'] = [note, approved]
  invalidate(s)
  const result = colleagueMessage(s, viewer, 'Ask Jo about blockers', at)!
  assert.equal(result.exchange?.answer, facts.blocked)
  assert.doesNotMatch(JSON.stringify(result), /review|client/)
  assert.deepEqual(inbox(s, { ...sam, names }, at), [])
  const second = createNote('The task is complete.', 'member-1', at)
  second.sharedUntil = approved.sharedUntil
  s.notes['member-1'].unshift(second)
  invalidate(s)
  assert.match(inbox(s, viewer, at)[0].answer, /conflict/)
  assert.equal(
    inbox(s, { ...viewer, role: 'member-1' }, at)[0].followUp,
    questions.status,
  )
})
