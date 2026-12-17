import assert from 'node:assert/strict'
import test from 'node:test'
import { finish, newSpace, sampleViewer } from './standup'
import { control, view } from './workspace'
import { preview } from './memory'

const at = Date.parse('2026-12-16T10:00:00Z')
const maya = sampleViewer('maya'),
  sam = sampleViewer('sam')
const start = () => newSpace(at, 'TEST')
test('withdraw the last grant even when an older note was shared last', () => {
  const s = newSpace(at, 'LIVE')
  const save = (text: string) =>
    control(s, maya, { type: 'save', text }, at).noteId!
  const blocked = save('I am blocked.')
  const fixed = save('The cursor is fixed.')
  control(s, maya, { type: 'share', id: fixed, hours: 24 }, at)
  control(s, maya, { type: 'share', id: blocked, hours: 1 }, at)
  const retract = () =>
    control(
      s,
      maya,
      {
        type: 'message',
        text: 'Please do not share the last update.',
      },
      at,
    )
  assert.match(retract().reply!, /withdrew/)
  assert.deepEqual(
    view(s, maya, at).preparation?.facts,
    preview('The cursor is fixed.', 'maya'),
  )
  control(s, maya, { type: 'message', text: 'I am blocked.' }, at)
  assert.match(retract().reply!, /withdrew/)
  assert.deepEqual(
    view(s, maya, at).preparation?.facts,
    preview('The cursor is fixed.', 'maya'),
  )
  control(s, maya, { type: 'share', id: blocked, hours: 1 }, at)
  for (const note of s.notes.maya) delete note.sharedRevision
  assert.match(retract().reply!, /stopped sharing/)
  assert.deepEqual(view(s, maya, at).preparation?.facts, [])
})
test('editing a project-only note preserves its scope after removing the instruction', () => {
  const s = start()
  const first = control(
    s,
    maya,
    {
      type: 'save',
      text: 'I prefer mornings. Only in this project.',
    },
    at,
  )
  const edited = control(
    s,
    maya,
    {
      type: 'save',
      id: first.noteId!,
      text: 'I prefer afternoons.',
    },
    at,
  )
  assert.equal(
    s.notes.maya.find((n) => n.id === edited.noteId)?.projectOnly,
    true,
  )
})
function meet(s = start()) {
  const id = control(s, sam, { type: 'standup' }, at).job!
  assert.equal(finish(s, id, at), true)
  assert.equal(finish(s, id, at), false)
  return view(s, sam, at).standups[0]
}
test('one board, different personal plans and a single changed premise', () => {
  const s = start()
  assert.match(meet(s).plan!.title, /sample/)
  assert.doesNotMatch(JSON.stringify(view(s, maya, at)), /keyboard|shortcut/)
  const { noteId } = control(
    s,
    maya,
    {
      type: 'save',
      id: s.notes.maya[0].id,
      text: 'The format is stable, but the way we get the next page will change.',
    },
    at,
  )
  assert.equal(view(s, sam, at).standups[0].status, 'outdated')
  control(s, maya, { type: 'share', id: noteId!, hours: 1 }, at)
  assert.match(meet(s).plan!.title, /keyboard/)
})
test('held work, conflict and no indirect disclosure', () => {
  const s = start()
  const { noteId } = control(
    s,
    maya,
    {
      type: 'save',
      text: 'The cursor will change. Birch has me booked Friday for a snowboard trip.',
    },
    at,
  )
  control(s, maya, { type: 'share', id: noteId!, hours: 1 }, at)
  assert.match(meet(s).recap!, /disagree/)
  assert.doesNotMatch(JSON.stringify(view(s, sam, at)), /Birch|trip|snowboard/)
  assert.deepEqual(preview('I deployed the wrong build', 'maya'), [
    'The deployed version may be wrong. Verify staging before testing.',
  ])
  assert.deepEqual(
    preview("Don't share this. The cursor will change.", 'maya'),
    [],
  )
  assert.deepEqual(preview("I'll be away Friday to go snowboarding.", 'maya'), [
    'Unavailable on Friday.',
  ])
})
test('expiry, permission loss and withdrawal suppress decisions, summaries and late jobs', () => {
  const s = start()
  const m = meet(s)
  control(
    s,
    sam,
    { type: 'decision', id: m.id, planId: m.plan!.id, decision: 'accepted' },
    at,
  )
  assert.equal(view(s, maya, at).standups[0].plan?.decision, 'proposed')
  assert.equal(view(s, sam, at + 86400000).standups[0].plan, undefined)
  assert.deepEqual(view(s, { ...sam, issues: [] }, at).standups, [])
  const job = control(s, sam, { type: 'standup' }, at).job!
  const id = s.notes.maya[0].id
  assert.throws(() => control(s, sam, { type: 'forget', id }, at))
  control(s, maya, { type: 'withdraw', id }, at)
  assert.equal(finish(s, job, at), false)
  assert.ok(
    view(s, sam, at).standups.every(
      (x) => !x.plan && !x.recap && !x.discussion,
    ),
  )
  assert.throws(() =>
    control(
      s,
      sam,
      { type: 'decision', id: m.id, planId: m.plan!.id, decision: 'accepted' },
      at,
    ),
  )
  assert.match(meet(s).recap!, /unconfirmed/)
})
test('wrong target never grants connection, real sites reject simulated checks', () => {
  const s = start()
  control(s, maya, { type: 'check', check: 'wrong-build' }, at)
  assert.match(meet(s).recap!, /183/)
  control(s, maya, { type: 'check', check: 'passed' }, at)
  assert.match(meet(s).plan!.title, /Review/)
  assert.throws(() =>
    control(
      s,
      { ...maya, mode: 'LIVE' },
      { type: 'check', check: 'passed' },
      at,
    ),
  )
})
test('private recall uses current notes, removed notes, chat and attachments do not survive', () => {
  const s = start()
  const message = (text: string, excerpt?: string) =>
    control(s, maya, { type: 'message', text, excerpt }, at)
  message('List my tasks', 'confidential-excerpt')
  message('Hello')
  message('Remember that Birch is delayed')
  assert.match(message('weekly summary').reply!, /Birch/)
  message('Forget Birch')
  assert.doesNotMatch(
    JSON.stringify(s),
    /Birch|confidential-excerpt|Hello|weekly summary/,
  )
})

test('a changed Jira task cannot inherit or receive approval for the previous steps', () => {
  const s = start(),
    meeting = meet(s)
  const accept = {
    type: 'decision',
    id: meeting.id,
    planId: meeting.plan!.id,
    decision: 'accepted',
  } as const
  control(s, sam, accept, at)
  const updated = {
    ...sam,
    issues: sam.issues.filter((i) => i.kind !== 'filters'),
  }
  assert.equal(view(s, updated, at).standups[0].plan?.decision, 'proposed')
  assert.throws(() => control(s, updated, accept, at), /out of date/)
})

test('only explicit dictation and recognized facts survive a local conversation', () => {
  const space = start()
  const voice = (text: string) =>
    control(space, maya, { type: 'message', text, source: 'voice' }, at)
  voice('This is an unrecognized casual remark.')
  voice('I will be away Friday to visit my parents.')
  voice('Do not save this. The cursor will change.')
  assert.equal(space.notes.maya.length, 2)
  assert.equal(space.notes.maya[0].text, 'Unavailable on Friday.')
  assert.doesNotMatch(
    JSON.stringify(space),
    /parents|casual|cursor will change/,
  )
  voice('Remember to check staging')
  voice('Forget staging')
  assert.equal(space.notes.maya[0].text, 'to check staging')
})
