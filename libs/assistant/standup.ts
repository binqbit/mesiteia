import { createHash, randomUUID } from 'node:crypto'
import type { Issue, Note, Role, Standup, State } from '../common/contract'
import { demoWorkspaces } from '../common/workspaces'
import { active, createNote, facts } from './memory'
import { nextMorning, projectZone } from './calendar'

export type Pair<T> = Record<Role, T>
export type Viewer = Pick<
  State,
  'mode' | 'names' | 'issues' | 'role' | 'project'
>
export interface Meeting {
  id: string
  createdAt: string
  // A new grant, expiry or edit makes a previous meeting unusable.
  revision: number
  deadline: number
  decisions: Partial<Pair<{ planId: string; value: 'accepted' | 'declined' }>>
  record?: Pick<
    Extract<Standup, { status: 'ready' }>,
    'recap' | 'discussion'
  > & { outcome: Outcome }
}
export interface Space {
  notes: Pair<Note[]>
  scheduled: Pair<boolean>
  timeZone?: string
  nextRun?: number
  revision: number
  meetings: Meeting[]
  check: State['check']
}
export const other = (role: Role): Role => (role === 'maya' ? 'sam' : 'maya')
export function sampleViewer(
  role: Role,
  mode: 'DEMO' | 'TEST' = 'DEMO',
  workspace: (typeof demoWorkspaces)[number] = demoWorkspaces[0],
): Viewer {
  const issues: Issue[] = [
    {
      key: workspace.prefix + '-42',
      kind: 'search',
      summary: 'Search API v2',
      status: 'In Progress',
    },
    {
      key: workspace.prefix + '-51',
      kind: 'adapter',
      summary: 'Connect the search adapter',
      status: 'Blocked',
    },
  ]
  if (role === 'sam')
    issues.push(
      {
        key: workspace.prefix + '-37',
        kind: 'filters',
        summary: 'Finish search filters',
        status: 'In Progress',
      },
      {
        key: workspace.prefix + '-56',
        kind: 'shortcut',
        summary: 'Fix the keyboard shortcut',
        status: 'To Do',
      },
    )
  return {
    mode,
    role,
    project: workspace.label,
    issues,
    names: { maya: 'Maya', sam: 'Sam' },
  }
}

export function newSpace(at: number, mode: State['mode']): Space {
  const space: Space = {
    notes: { maya: [], sam: [] },
    scheduled: { maya: false, sam: false },
    timeZone: projectZone,
    revision: 0,
    meetings: [],
    check: 'pending',
  }
  if (mode !== 'LIVE') {
    for (const role of ['maya', 'sam'] as const) {
      const note = createNote(
        role === 'maya'
          ? 'The response format is stable. The cursor is fixed. I still need to test v2 on staging build 184.'
          : 'I can use sample responses for the adapter. Finish filters first, then consider the keyboard shortcut.',
        role,
        at,
      )
      note.sharedUntil = new Date(at + 86400000).toISOString()
      space.notes[role].push(note)
    }
  }
  return space
}
export function authorized(v: Viewer) {
  return (
    v.issues.some((i) => i.kind === 'search') &&
    v.issues.some((i) => i.kind === 'adapter')
  )
}
export function invalidate(space: Space) {
  space.revision++
  for (const m of space.meetings) {
    delete m.record
    m.decisions = {}
  }
}
function current(m: Meeting, s: Space, at: number) {
  return m.revision === s.revision && m.deadline > at
}

export function nextStandup(at: number, zone = projectZone) {
  return nextMorning(at, zone)
}

export function begin(s: Space, at: number) {
  const latest = s.meetings[0]
  if (latest && !latest.record && current(latest, s, at)) return latest.id
  const deadline = Math.min(
    at + 86400000,
    ...Object.values(s.notes)
      .flat()
      .filter((n) => active(n, at))
      .map((n) => Date.parse(n.sharedUntil!)),
  )
  const meeting: Meeting = {
    id: randomUUID(),
    createdAt: new Date(at).toISOString(),
    revision: s.revision,
    deadline,
    decisions: {},
  }
  s.meetings = [meeting, ...s.meetings.slice(0, 29)]
  return meeting.id
}

type Outcome =
  'conflict' | 'wait' | 'alternative' | 'samples' | 'review' | 'risk'
export function finish(s: Space, id: string, at: number) {
  const m = s.meetings.find((x) => x.id === id)
  if (!m || m.record || !current(m, s, at)) return false
  const allowed = (role: Role) =>
    new Set(
      s.notes[role].filter((n) => active(n, at)).flatMap((n) => n.preview),
    )
  const maya = allowed('maya'),
    sam = allowed('sam')
  const discussion: NonNullable<Standup['discussion']> = []
  function say(role: Role, text: string) {
    discussion.push({ role, text })
  }
  function ask(question: string, yes: string, no: string) {
    say('sam', question)
    const answer = [yes, no].filter((f) => maya.has(f))
    say(
      'maya',
      answer.length === 2
        ? 'These updates conflict. Please confirm the latest position.'
        : (answer[0] ?? 'I don’t have a confirmed answer to share.'),
    )
    return answer.length === 2 ? 'conflict' : answer[0]
  }
  const format = ask(
    'Is the search response format settled?',
    facts.stable,
    facts.changing,
  )
  const cursor =
    format === facts.stable
      ? ask(
          'Can the adapter rely on the pagination cursor?',
          facts.fixed,
          facts.moving,
        )
      : undefined
  const risk = maya.has(facts.risk) || sam.has(facts.risk)
  if (maya.has(facts.pending)) say('maya', facts.pending)
  if (sam.has(facts.mock)) say('sam', facts.mock)
  for (const role of ['maya', 'sam'] as const)
    for (const f of allowed(role))
      if (f.startsWith('Unavailable') || f === facts.risk) say(role, f)
  const outcome: Outcome = risk
    ? 'risk'
    : format === 'conflict' || cursor === 'conflict'
      ? 'conflict'
      : format === facts.changing || cursor === facts.moving
        ? 'alternative'
        : cursor !== facts.fixed || !sam.has(facts.mock)
          ? 'wait'
          : s.check === 'passed'
            ? 'review'
            : 'samples'
  const recap = {
    risk: 'Check the deployed version before any integration work.',
    conflict:
      'The updates disagree. Confirm the contract before starting the adapter.',
    alternative:
      'The contract is changing. Leave the adapter on hold and work independently.',
    wait: 'One dependency is still unconfirmed. Keep the adapter on hold and ask for clarification.',
    review:
      'The simulated v2 check on staging build 184 passed. A person can now review the connection.',
    samples:
      'The format and cursor are stable. Work can start with sample data. ' +
      (s.check === 'wrong-build'
        ? 'Build 183 does not verify build 184.'
        : 'The live connection still needs verification.'),
  }[outcome]
  m.record = { recap, discussion, outcome }
  return true
}

export function readMeeting(
  m: Meeting,
  s: Space,
  v: Viewer,
  at: number,
): Standup {
  const base = { id: m.id, createdAt: m.createdAt }
  if (!current(m, s, at) || !authorized(v))
    return { ...base, status: 'outdated' }
  if (!m.record) return { ...base, status: 'pending' }
  const { outcome, discussion, recap } = m.record
  const work = (kind: Issue['kind']) => v.issues.find((i) => i.kind === kind)
  const shortcut = work('shortcut'),
    filters = work('filters')
  const review = outcome === 'review'
  const safe = outcome === 'samples' || review
  const steps: string[] = []
  let title: string
  if (v.role === 'maya') {
    title = safe
      ? 'Verify the search contract'
      : 'Clarify the search dependency'
    steps.push(
      safe
        ? 'Check the response format and pagination on staging.'
        : 'Confirm the response format and cursor before handing off the adapter.',
    )
    steps.push(
      v.mode === 'LIVE'
        ? 'Send a verified result through your team’s review process.'
        : review
          ? 'Review the simulated result with the adapter owner.'
          : 'Run the search v2 check on staging build 184.',
    )
  } else {
    if (filters)
      steps.push('Finish ' + filters.key + ' · ' + filters.summary + '.')
    if (safe) {
      title = review
        ? 'Review the live connection'
        : 'Build the adapter with sample data'
      steps.push('Use sample responses for ' + work('adapter')!.key + '.')
      steps.push(
        review
          ? 'Review the check with the search owner before connecting.'
          : 'Keep the service disconnected. Ask the search owner to verify ' +
              (v.mode === 'LIVE'
                ? 'the target build.'
                : 'v2 on staging build 184.'),
      )
    } else {
      title =
        outcome === 'alternative' && shortcut
          ? 'Switch to the keyboard shortcut'
          : 'Hold the adapter'
      steps.push(
        outcome === 'alternative' && shortcut
          ? 'Take ' + shortcut.key + ' · ' + shortcut.summary + '.'
          : 'Ask for the missing confirmation before starting integration.',
      )
    }
  }
  for (const d of discussion ?? [])
    if (d.text.startsWith('Unavailable'))
      steps.push(
        'Plan around ' + v.names[d.role] + '’s availability. ' + d.text,
      )
  steps.push(
    'Revisit by ' +
      new Date(m.deadline).toISOString().slice(0, 16).replace('T', ' ') +
      ' UTC.',
  )
  // Only the proposal actually shown to this person can carry their decision.
  const planId = createHash('sha256')
    .update(JSON.stringify([m.id, v.role, title, steps]))
    .digest('hex')
  const approved = m.decisions[v.role]
  return {
    ...base,
    status: 'ready',
    validUntil: new Date(m.deadline).toISOString(),
    recap,
    discussion,
    plan: {
      id: planId,
      title,
      steps,
      decision: approved?.planId === planId ? approved.value : 'proposed',
    },
  }
}
