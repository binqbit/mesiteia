import assert from 'node:assert/strict'
import test from 'node:test'
import type { Issue } from '../common/contract'
import { questions } from '../common/colleagues'
import { localReply } from '../common/reply-language'
import { facts } from './memory'
import { finish, newSpace, type Space, type Viewer } from './standup'
import { control, view } from './workspace'

// These are the fields the resolver can supply after checking both accounts.
// Exercise an empty LIVE workspace without contacting Jira or using demo grants.
const at = Date.UTC(2026, 11, 16)
const pair: Issue[] = [
  {
    key: 'LINK-41',
    kind: 'search',
    summary: 'Search API',
    status: 'In Progress',
  },
  {
    key: 'LINK-42',
    kind: 'adapter',
    summary: 'Search adapter',
    status: 'In Progress',
  },
]
const provider: Viewer = {
  mode: 'LIVE',
  role: 'maya',
  names: { maya: 'Alex', sam: 'Dana' },
  project: 'LINK',
  issues: pair,
}
const consumer: Viewer = { ...provider, role: 'sam' }
const stable =
  'The response format is stable. The cursor is fixed. Draft seven was a mess.'
const changing =
  'The response format is stable. The cursor will change. Draft seven was a mess.'

function share(s: Space, v: Viewer, text: string, id?: string) {
  const note = control(s, v, { type: 'save', text, id }, at)
  assert.ok(note.noteId)
  control(s, v, { type: 'share', id: note.noteId, hours: 1 }, at)
  return note.noteId
}

function meet(s: Space, v = consumer) {
  const { job } = control(s, v, { type: 'standup' }, at)
  assert.ok(job)
  assert.ok(finish(s, job, at))
  const report = view(s, v, at).standups[0]
  assert.equal(report.status, 'ready')
  return report
}

test('a LIVE pair can switch from sample data to independent work without a Jira change', () => {
  const s = newSpace(at, 'LIVE')
  const original = structuredClone(pair)
  const { noteId } = control(
    s,
    provider,
    {
      type: 'message',
      source: 'chat',
      text: 'Remember the cursor needs a second look.',
    },
    at,
  )
  assert.ok(noteId)
  assert.deepEqual(view(s, consumer, at).notes, [])
  const approved = share(s, provider, stable, noteId)
  assert.deepEqual(view(s, provider, at).preparation?.facts, [
    facts.stable,
    facts.fixed,
  ])
  assert.match(meet(s).recap, /unconfirmed/)
  share(s, consumer, 'I can use sample responses for the adapter.')
  const first = meet(s)
  assert.equal(first.plan.title, 'Build the adapter with sample data')
  assert.ok(first.plan.steps.includes('Use sample responses for LINK-42.'))
  assert.match(first.recap, /still needs verification/)
  assert.match(first.plan.steps.join(' '), /Keep the service disconnected/)
  assert.doesNotMatch(
    JSON.stringify(first),
    /Draft seven|second look|build 184|simulated/,
  )
  const accept = {
    type: 'decision',
    id: first.id,
    planId: first.plan.id,
    decision: 'accepted',
  } as const
  control(s, consumer, accept, at)
  const replacement = share(s, provider, changing, approved)
  assert.throws(() => control(s, consumer, accept, at), /out of date/)
  const second = meet(s)
  assert.equal(second.plan.title, 'Prepare adapter error tests')
  assert.match(second.plan.steps.join(' '), /timeout and cancellation/)
  assert.match(second.plan.steps.join(' '), /Keep the service disconnected/)
  assert.match(second.recap, /contract is changing/)
  assert.doesNotMatch(
    JSON.stringify(second),
    /Draft seven|keyboard|Use sample responses for|build 184|ALD-/,
  )
  assert.deepEqual(pair, original)
  control(s, provider, { type: 'withdraw', id: replacement }, at)
  assert.equal(view(s, consumer, at).standups[0].status, 'outdated')
})

test('only the integrator sees a selected Jira alternative while it remains accessible', () => {
  const s = newSpace(at, 'LIVE')
  share(s, provider, changing)
  const selected: Viewer = {
    ...consumer,
    issues: [
      ...pair,
      {
        key: 'LINK-71',
        kind: 'shortcut',
        summary: 'Check screen reader labels',
        status: 'To Do',
      },
    ],
  }
  const report = meet(s, selected)
  assert.equal(report.plan.title, 'Switch to independent work')
  assert.ok(
    report.plan.steps.includes('Take LINK-71 · Check screen reader labels.'),
  )
  assert.doesNotMatch(JSON.stringify(report), /keyboard|Draft seven/)
  assert.doesNotMatch(
    JSON.stringify(view(s, provider, at)),
    /LINK-71|screen reader/,
  )
  assert.doesNotMatch(
    JSON.stringify(s.meetings),
    /LINK-71|screen reader|Draft seven/,
  )
  for (const language of ['uk', 'ru']) {
    const reply = localReply(
      [report.plan.title, ...report.plan.steps].join('\n'),
      language,
    )
    assert.match(reply, /LINK-71 · Check screen reader labels/)
    assert.doesNotMatch(
      reply,
      /Switch to independent work|Keep the service disconnected/,
    )
  }
  const accept = {
    type: 'decision',
    id: report.id,
    planId: report.plan.id,
    decision: 'accepted',
  } as const
  control(s, selected, accept, at)
  const updated = view(s, consumer, at).standups[0]
  assert.equal(updated.plan?.title, 'Prepare adapter error tests')
  assert.equal(updated.plan.decision, 'proposed')
  assert.doesNotMatch(JSON.stringify(updated), /LINK-71|screen reader/)
  assert.throws(() => control(s, consumer, accept, at), /out of date/)
  assert.deepEqual(view(s, { ...selected, issues: [pair[0]] }, at).standups, [])
})

test('LIVE cannot present simulated staging checks or treat a user assertion as CI evidence', () => {
  const s = newSpace(at, 'LIVE')
  share(s, provider, stable + ' Staging passed. The API is ready.')
  share(s, consumer, 'I can use sample responses for the adapter.')
  assert.throws(
    () => control(s, provider, { type: 'check', check: 'passed' }, at),
    /disabled/,
  )
  assert.equal(meet(s).plan.title, 'Build the adapter with sample data')
  const simulated = newSpace(at, 'TEST')
  simulated.check = 'passed'
  const id = control(
    simulated,
    { ...consumer, mode: 'TEST' },
    { type: 'standup' },
    at,
  ).job!
  assert.ok(finish(simulated, id, at))
  assert.equal(view(simulated, consumer, at).standups[0].status, 'outdated')
})

test('an unstable format or cursor replaces an earlier automatic sample plan', () => {
  for (const text of [
    'The response format is unstable.',
    'The cursor is no longer fixed.',
    'The pagination cursor is unstable.',
  ]) {
    const s = newSpace(at, 'LIVE')
    control(
      s,
      provider,
      {
        type: 'message',
        text: 'The response format and the pagination cursor are stable.',
      },
      at,
    )
    control(s, consumer, { type: 'message', text: 'Mocks are fine.' }, at)
    assert.equal(meet(s).plan.title, 'Build the adapter with sample data')
    control(s, provider, { type: 'message', text }, at)
    assert.equal(view(s, consumer, at).standups[0].status, 'outdated', text)
    const next = meet(s)
    assert.equal(next.plan.title, 'Prepare adapter error tests', text)
    assert.match(next.recap, /contract may change/)
    assert.doesNotMatch(JSON.stringify(next), /cursor will change/)
  }
})

test('a mention of mocks or an uncertain API report cannot authorize the adapter', () => {
  for (const text of [
    'Mocks are unavailable.',
    'Mocks are broken.',
    'I never can use mocks.',
    'I cannot use sample data.',
  ]) {
    const s = newSpace(at, 'LIVE')
    share(s, provider, stable)
    control(s, consumer, { type: 'message', text }, at)
    assert.equal(meet(s).plan.title, 'Hold the adapter', text)
  }
  const unconfirmed = newSpace(at, 'LIVE')
  share(unconfirmed, consumer, 'I can work with mocks.')
  control(
    unconfirmed,
    provider,
    {
      type: 'message',
      text: 'The response format looks stable. The cursor is ready.',
    },
    at,
  )
  assert.equal(meet(unconfirmed).plan.title, 'Hold the adapter')
})

test('doubt, unpunctuated questions and third-party capability are insufficient handoff evidence', () => {
  for (const [viewer, examples] of [
    [
      provider,
      [
        'I don’t think the response format is stable. The cursor is fixed.',
        'I doubt the format and cursor are stable.',
        'I am not convinced the cursor is fixed. The response format is stable.',
        'The format is stable. Is the cursor fixed',
        'The response format and cursor are stable only if the check passes.',
      ],
    ],
    [
      consumer,
      [
        'Alex can use mocks.',
        'I doubt I can use mocks.',
        'I am unsure whether the sample responses will work.',
      ],
    ],
  ] as const) {
    for (const text of examples) {
      const s = newSpace(at, 'LIVE')
      if (viewer.role === provider.role) share(s, consumer, 'I can use mocks.')
      else share(s, provider, stable)
      control(s, viewer, { type: 'message', text }, at)
      assert.equal(meet(s).plan.title, 'Hold the adapter', text)
      control(s, viewer, { type: 'save', text }, at)
      assert.deepEqual(view(s, viewer, at).notes[0].preview, [], text)
    }
  }
})

test('the integrator can correct an earlier automatic confirmation and manual conflicts require clarification', () => {
  const s = newSpace(at, 'LIVE')
  share(s, provider, stable)
  const say = (text: string) =>
    control(s, consumer, { type: 'message', text }, at)
  for (const correction of [
    'I can no longer use mocks.',
    'I cannot start with mocks.',
    'Mocks no longer work.',
    'Mocks are not usable.',
  ]) {
    say('I can use mocks.')
    assert.equal(meet(s).plan.title, 'Build the adapter with sample data')
    say(correction)
    assert.equal(
      view(s, provider, at).standups[0].status,
      'outdated',
      correction,
    )
    assert.deepEqual(view(s, consumer, at).preparation?.facts, [facts.noMock])
    assert.equal(meet(s).plan.title, 'Hold the adapter')
  }
  say('I can use sample responses for the adapter.')
  assert.deepEqual(view(s, consumer, at).preparation?.facts, [facts.mock])
  share(s, consumer, 'I cannot use mocks.')
  const conflict = meet(s)
  assert.match(conflict.recap, /disagree/)
  assert.deepEqual(
    conflict.meeting?.openQuestions.filter((q) => q.role === consumer.role),
    [{ role: consumer.role, question: questions.adapter }],
  )
  assert.doesNotMatch(
    JSON.stringify(conflict.discussion),
    /adapter (?:can|cannot) be tested/,
  )
})

const designPair: Viewer = {
  ...consumer,
  issues: [
    {
      key: 'BRAND-8',
      kind: 'search',
      summary: 'Approve a new logo',
      status: 'In Progress',
    },
    {
      key: 'BRAND-9',
      kind: 'adapter',
      summary: 'Publish the home page',
      status: 'In Progress',
    },
  ],
}
const designer = { ...designPair, role: 'maya' as const }

test('the same dependency can move from review to delivery to a missing handoff', () => {
  const s = newSpace(at, 'LIVE')
  const first = meet(s, designPair)
  assert.deepEqual(view(s, designer, at).preparation?.questions, [
    questions.status,
  ])
  assert.equal(first.plan.title, 'Check the project dependency')
  assert.match(first.plan.steps.join(' '), /BRAND-8 still blocks BRAND-9/)
  const review = share(s, designer, 'My task is ready for review.')
  assert.equal(meet(s, designPair).plan.title, 'Review the proposed handoff')
  share(s, designer, 'My task is complete.', review)
  assert.equal(meet(s, designPair).plan.title, 'Verify the delivered work')
  share(s, designPair, 'I am blocked.')
  const stalled = meet(s, designPair)
  assert.equal(stalled.plan.title, 'Identify what is still missing')
  assert.match(stalled.recap, /reports completion.*still blocked/)
  const other = view(s, designer, at).standups[0]
  assert.equal(other.plan?.title, 'Check the missing handoff')
  assert.deepEqual(other.meeting, stalled.meeting)
  assert.doesNotMatch(
    JSON.stringify([s.meetings, first, stalled, other]),
    /API|adapter|cursor|format|staging|search/i,
  )
  assert.doesNotMatch(JSON.stringify(s.meetings), /BRAND-|logo|home page/)
})

test('a private backup only appears while its owner has access and the handoff is waiting', () => {
  const s = newSpace(at, 'LIVE')
  const selected: Viewer = {
    ...designPair,
    issues: [
      ...designPair.issues,
      {
        kind: 'shortcut',
        key: 'BRAND-12',
        summary: 'Write release notes',
        status: 'Open',
      },
    ],
  }
  const update = share(s, designer, 'My work is in progress.')
  const report = meet(s, selected)
  assert.equal(report.plan.title, 'Switch to independent work')
  assert.match(
    report.plan.steps.join(' '),
    /Take BRAND-12 · Write release notes/,
  )
  assert.doesNotMatch(JSON.stringify(s.meetings), /BRAND-12|release notes/)
  const refreshed = view(s, designPair, at).standups[0]
  assert.equal(refreshed.plan?.title, 'Find work you can start independently')
  assert.notEqual(refreshed.plan.id, report.plan.id)
  share(s, designer, 'My task is complete.', update)
  const handoff = meet(s, selected)
  assert.doesNotMatch(JSON.stringify(handoff), /BRAND-12|release notes/)
})

test('general plans translate the work, keys and warnings without implying API use', () => {
  for (const [updates, heading] of [
    [[], 'Check the project dependency'],
    [['Work is in progress.'], 'Find work you can start independently'],
    [['Work is blocked.'], 'Clarify what would unblock your work'],
    [['Work is ready for review.'], 'Review the proposed handoff'],
    [['The task is complete.'], 'Verify the delivered work'],
    [
      ['The task is complete.', 'Work is blocked.'],
      'Reconcile the work updates',
    ],
    [['I deployed the wrong build.'], 'Wait for deployment verification'],
  ] as const) {
    const s = newSpace(at, 'LIVE')
    for (const update of updates) share(s, designer, update)
    const report = meet(s, designPair)
    assert.equal(report.plan.title, heading)
    for (const viewer of [designPair, designer]) {
      const current = view(s, viewer, at).standups[0]
      assert.equal(current.status, 'ready')
      const lines = [current.recap, current.plan.title, ...current.plan.steps]
      for (const language of ['uk', 'ru']) {
        const answer = localReply(lines.join('\n'), language)
        assert.match(answer, /BRAND-8.*BRAND-9/)
        assert.doesNotMatch(answer.replaceAll(/BRAND-\d|UTC/g, ''), /[A-Za-z]/)
      }
    }
  }
})

test('the reason for a plan follows only current permitted facts', () => {
  const s = newSpace(at, 'LIVE')
  const update = share(s, provider, stable)
  assert.match(meet(s).meeting!.reason!, /usable samples/)
  share(s, consumer, 'I can use mocks.')
  assert.match(meet(s).meeting!.reason!, /can use samples/)
  const change = share(s, provider, changing, update)
  assert.equal(meet(s).meeting?.reason, facts.moving)
  control(s, provider, { type: 'withdraw', id: change }, at)
  assert.doesNotMatch(
    JSON.stringify(view(s, consumer, at)),
    /cursor will change/,
  )
})

test('chat uses permitted evidence before suggesting API-specific checks', () => {
  const s = newSpace(at, 'LIVE')
  const next = () =>
    control(
      s,
      designPair,
      {
        type: 'message',
        text: 'What should I work on next?',
      },
      at,
    ).reply!
  const first = next()
  assert.match(first, /BRAND-9 · Publish the home page/)
  assert.doesNotMatch(first, /adapter|cursor|format/i)
  assert.match(localReply(first, 'uk'), /Запитай колегу/)
  assert.match(localReply(first, 'ru'), /Спроси коллегу/)
  const release = share(s, designer, stable)
  assert.match(next(), /cursor/)
  control(s, designer, { type: 'withdraw', id: release }, at)
  assert.equal(next(), first)
})
