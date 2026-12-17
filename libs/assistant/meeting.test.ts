import test from 'node:test'
import assert from 'node:assert/strict'
import { demoWorkspaces } from '../common/workspaces'
import { questions } from '../common/colleagues'
import { createNote, facts } from './memory'
import { roster } from './scheduling'
import {
  begin,
  finish,
  invalidate,
  newSpace,
  prepareDiscussion,
  prepareMeeting,
  readMeeting,
  sampleViewer,
} from './standup'
import { prepareDiscussionRequest } from './meeting-model'
import { control } from './workspace'

const at = Date.parse('2026-12-16T10:00:00Z')
const birch = demoWorkspaces[1]
const jo = sampleViewer('member-1', 'TEST', birch)
const sam = sampleViewer('sam', 'TEST', birch)
const maya = sampleViewer('maya', 'TEST', birch)

test('every participant has an opening, a shared conclusion and an individual follow-up', () => {
  const s = newSpace(at, 'TEST')
  assert.ok(roster(s, jo.names))
  const note = createNote(
    'My task is blocked. I need help with my task. Friday I am away for a dentist visit.',
    jo.role,
    at,
  )
  note.sharedUntil = new Date(at + 3600000).toISOString()
  s.notes[jo.role].push(note)
  s.notes[jo.role].push(createNote('Secret from my past calls.', jo.role, at))
  invalidate(s)
  const prep = prepareMeeting(s, jo, at)
  assert.deepEqual(prep.facts, [
    facts.blocked,
    facts.help,
    'Unavailable on Friday.',
  ])
  assert.ok(prep.questions.some((q) => q.includes('handoff')))
  const prompt = prepareDiscussionRequest(prepareDiscussion(s, at))
  assert.doesNotMatch(
    prompt.body,
    /Maya|Jo\b|Sam\b|dentist|Secret|keyboard|member-/,
  )
  const id = begin(s, at)
  assert.ok(finish(s, id, at))
  const report = readMeeting(s.meetings[0], s, jo, at)
  assert.equal(report.status, 'ready')
  assert.deepEqual(
    new Set(report.discussion.map((t) => t.phase)),
    new Set(['update', 'clarify', 'sync', 'handoff']),
  )
  const introductions = report.discussion
    .filter((t) => t.phase === 'update')
    .map((t) => t.role)
  assert.equal(introductions.length, 3)
  assert.deepEqual(introductions.sort(), Object.keys(jo.names).sort())
  assert.match(report.plan.title, /unblock/)
  assert.match(report.plan.steps[0], /smallest change/)
  assert.ok(
    report.meeting?.openQuestions.some(
      (q) => q.role === jo.role && q.question.includes('help'),
    ),
  )
  assert.match(JSON.stringify(report.meeting?.coordination), /absences/)
  for (const viewer of [maya, sam]) {
    const teammate = readMeeting(s.meetings[0], s, viewer, at)
    assert.deepEqual(teammate.meeting, report.meeting)
    assert.notEqual(teammate.plan?.id, report.plan.id)
    assert.ok(
      teammate.plan?.steps.some(
        (step) => step.includes('Jo') && step.includes('Friday'),
      ),
    )
  }
  assert.doesNotMatch(
    JSON.stringify(report),
    /keyboard|shortcut|filters|dentist|Secret/,
  )
  assert.equal(
    readMeeting(s.meetings[0], s, jo, at + 3600000).status,
    'outdated',
  )
  control(s, jo, { type: 'withdraw', id: note.id }, at)
  assert.equal(readMeeting(s.meetings[0], s, maya, at).meeting, undefined)
})

test('contradictory updates become one owner question and preserve independent availability', () => {
  const s = newSpace(at, 'TEST')
  roster(s, jo.names)
  for (const text of [
    'My task is complete.',
    'My task is blocked. I am away Friday.',
  ]) {
    const note = createNote(text, jo.role, at)
    note.sharedUntil = new Date(at + 3600000).toISOString()
    s.notes[jo.role].push(note)
  }
  invalidate(s)
  assert.ok(finish(s, begin(s, at), at))
  const report = readMeeting(s.meetings[0], s, jo, at)
  assert.equal(report.status, 'ready')
  assert.deepEqual(
    report.meeting?.updates.find((u) => u.role === jo.role)?.facts,
    ['Unavailable on Friday.'],
  )
  assert.deepEqual(
    report.meeting?.openQuestions.filter((q) => q.role === jo.role),
    [{ role: jo.role, question: questions.status }],
  )
  assert.equal(
    report.plan.steps.filter((step) => step === questions.status).length,
    1,
  )
  assert.match(JSON.stringify(report.discussion), /updates conflict/)
  for (const claim of [facts.done, facts.blocked])
    assert.ok(!JSON.stringify(report).includes(claim))
})

test('facilitation can change the conversation while the evidence decides the outcome', () => {
  const s = newSpace(at, 'TEST')
  const first = begin(s, at)
  finish(s, first, at)
  const initial = s.meetings[0].record!
  const next = begin(s, at)
  assert.ok(
    finish(s, next, at, {
      order: [2, 1, 3, 0],
      clarify: [0],
      focus: 'blocking',
    }),
  )
  const revised = s.meetings[0].record!
  assert.equal(initial.outcome, revised.outcome)
  assert.equal(initial.discussion[0].role, 'sam')
  assert.equal(revised.discussion[0].role, 'maya')
  assert.ok(
    revised.discussion.some(
      (d) => d.phase === 'clarify' && d.text.includes('sample responses?'),
    ),
  )
  assert.ok(
    revised.discussion.some(
      (d) => d.phase === 'sync' && d.text.includes('resolved first'),
    ),
  )
  assert.equal(revised.meeting?.openQuestions[0].role, 'maya')
  assert.match(revised.meeting!.openQuestions[0].question, /staging/)
})

test('private data from a smaller team cannot enter a larger team report', () => {
  const s = newSpace(at, 'TEST')
  finish(s, begin(s, at), at)
  const ready = s.meetings[0]
  delete ready.roster
  const queued = begin(s, at)
  assert.equal(readMeeting(ready, s, sampleViewer('sam'), at).status, 'ready')
  assert.equal(readMeeting(ready, s, jo, at).status, 'outdated')
  roster(s, jo.names)
  assert.equal(finish(s, queued, at), false)
  assert.equal(readMeeting(ready, s, maya, at).status, 'outdated')
})

test('changing an unshared detail does not affect any approved question, answer or joint decision', () => {
  const s = newSpace(at, 'TEST')
  const first = begin(s, at)
  finish(s, first, at)
  const before = s.meetings[0].record
  const note = createNote(
    'I deployed the wrong version yesterday. Hidden reason.',
    'maya',
    at,
  )
  s.notes.maya.unshift(note)
  finish(s, begin(s, at), at)
  assert.deepEqual(s.meetings[0].record, before)
  note.sharedUntil = new Date(at + 10000).toISOString()
  invalidate(s)
  finish(s, begin(s, at), at)
  const risk = s.meetings[0].record!
  assert.equal(risk.outcome, 'risk')
  assert.doesNotMatch(JSON.stringify(risk), /Hidden|yesterday/)
  assert.ok(
    risk.meeting?.openQuestions.some((q) => q.question.includes('version')),
  )
})

test('agents outside the original pair can propose a handoff and check availability without committing anyone', () => {
  const s = newSpace(at, 'TEST')
  const names = { ...jo.names, 'member-2': 'Charlie' }
  roster(s, names)
  const update = (role: 'member-1' | 'member-2', text: string) => {
    const n = createNote(text, role, at)
    n.sharedUntil = new Date(at + 3600000).toISOString()
    s.notes[role].push(n)
    invalidate(s)
    return n
  }
  update('member-1', 'My task is blocked.')
  const done = update('member-2', 'The task is complete.')
  assert.ok(
    prepareMeeting(s, { ...jo, names }, at).questions.includes(
      questions.availability,
    ),
  )
  const id = begin(s, at)
  finish(s, id, at)
  const report = readMeeting(s.meetings[0], s, { ...jo, names }, at)
  assert.equal(report.status, 'ready')
  assert.ok(
    report.discussion.some(
      (t) => t.role === 'member-1' && t.text === questions.availability,
    ),
  )
  assert.ok(
    report.meeting?.openQuestions.some(
      (q) => q.role === 'member-2' && q.question === questions.availability,
    ),
  )
  control(
    s,
    { ...jo, names, role: 'member-2' },
    { type: 'withdraw', id: done.id },
    at,
  )
  assert.ok(
    !prepareMeeting(s, { ...jo, names }, at).questions.includes(
      questions.availability,
    ),
  )
})

test('a Jira link alone does not authorize API-specific planning', () => {
  const s = newSpace(at, 'LIVE')
  const noEvidence = begin(s, at)
  finish(s, noEvidence, at)
  assert.doesNotMatch(
    JSON.stringify(s.meetings[0].record),
    /adapter|cursor|search|staging/i,
  )
  assert.equal(s.meetings[0].record?.outcome, 'unknown')
  const note = createNote('The cursor is fixed.', 'maya', at)
  s.notes.maya.push(note)
  const input = () =>
    JSON.parse(
      JSON.parse(prepareDiscussionRequest(prepareDiscussion(s, at)).body).input,
    )
  assert.doesNotMatch(JSON.stringify(input()), /adapter|cursor|search|staging/i)
  note.sharedUntil = new Date(at + 3600000).toISOString()
  invalidate(s)
  assert.match(JSON.stringify(input()), /cursor/)
  control(s, maya, { type: 'withdraw', id: note.id }, at)
  assert.doesNotMatch(JSON.stringify(input()), /adapter|cursor|search|staging/i)
})

test('a direct blocker takes priority over previous sample readiness', () => {
  const s = newSpace(at, 'TEST')
  control(s, sam, { type: 'message', text: 'I am blocked.' }, at)
  finish(s, begin(s, at), at)
  const record = s.meetings[0].record!
  assert.equal(record.outcome, 'blocked')
  assert.match(record.recap, /blocker/)
  assert.doesNotMatch(record.recap, /can start/)
})
