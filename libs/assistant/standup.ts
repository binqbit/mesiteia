import { createHash, randomUUID } from 'node:crypto'
import type { Issue, Note, Role, Standup, State } from '../common/contract'
import { demoWorkspaces } from '../common/workspaces'
import { createNote, facts } from './memory'
import { approvedFor, publishFacts, type ProjectFacts } from './project-facts'
import { roles, type Activity } from './scheduling'
import type { DiscussionGuide } from './meeting-model'
import { agendaFor, discuss, type AgendaEntry, type Outcome } from './meeting'
import { dependencies, isDependency } from './dependency'
import type { Preparation } from '../common/meeting'
import { nextMorning, projectZone } from './calendar'
import type { ExchangeRecord } from './colleagues'

type ByMember<T> = Record<Role, T>
export type Viewer = Pick<
  State,
  'mode' | 'names' | 'issues' | 'role' | 'project' | 'privateOnly'
>
export interface Meeting {
  id: string
  createdAt: string
  // A new grant, expiry or edit makes a previous meeting unusable.
  revision: number
  roster?: Role[]
  agenda?: AgendaEntry[]
  deadline: number
  decisions: Partial<
    ByMember<{ planId: string; value: 'accepted' | 'declined' }>
  >
  record?: Pick<
    Extract<Standup, { status: 'ready' }>,
    'recap' | 'discussion' | 'meeting'
  > & { outcome: Outcome }
}
// The worker never receives a Space. These are all the fields its query selects.
export type DiscussionState = Pick<
  Space,
  'scheduled' | 'check' | 'revision' | 'meetings'
>
export interface Space {
  // Verified account pseudonyms for private continuity. Never returned by view().
  siteOwners?: Partial<ByMember<string>>
  projectFacts: ProjectFacts
  notes: ByMember<Note[]>
  scheduled: ByMember<boolean>
  activity?: Activity
  timeZone?: string
  nextRun?: number
  withdrawals?: Partial<Record<Role, number>>
  exchanges?: ExchangeRecord[]
  revision: number
  meetings: Meeting[]
  check: State['check']
}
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
    names: {
      maya: 'Maya',
      sam: 'Sam',
      ...(workspace.id === 'birch' && { 'member-1': 'Jo' }),
    },
  }
}

export function newSpace(at: number, mode: State['mode']): Space {
  const space: Space = {
    projectFacts: {},
    notes: { maya: [], sam: [] },
    scheduled: { maya: true, sam: true },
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
      // Cover the first automatic standup after a full local day.
      note.automatic = true
      note.sharedUntil = new Date(at + 48 * 3600000).toISOString()
      space.notes[role].push(note)
    }
  }
  space.projectFacts = publishFacts(space.notes)
  return space
}
export function authorized(v: Viewer) {
  return (
    !v.privateOnly &&
    v.issues.some((i) => i.kind === 'search') &&
    v.issues.some((i) => i.kind === 'adapter')
  )
}
export function invalidate(space: Space) {
  space.projectFacts = publishFacts(space.notes)
  space.revision++
  for (const m of space.meetings) {
    delete m.agenda
    delete m.record
    m.decisions = {}
  }
}
function sameAudience(m: Meeting, roster: Role[]) {
  const original = m.roster ?? ['maya', 'sam']
  return (
    roster.length === original.length &&
    roster.every((role) => original.includes(role))
  )
}

function current(m: Meeting, s: DiscussionState, at: number) {
  return (
    m.revision === s.revision &&
    m.deadline > at &&
    sameAudience(m, Object.keys(s.scheduled) as Role[])
  )
}

export function pendingMeeting(s: DiscussionState, id: string, at: number) {
  const m = s.meetings.find((item) => item.id === id)
  return m?.agenda && !m.record && current(m, s, at) ? m : undefined
}

export function nextStandup(at: number, zone = projectZone) {
  return nextMorning(at, zone)
}

export function begin(s: Space, at: number) {
  const latest = s.meetings[0]
  if (latest && pendingMeeting(s, latest.id, at)) return latest.id
  const deadline = Math.min(
    at + 86400000,
    ...roles(s).flatMap((role) =>
      approvedFor(s.projectFacts, role, at).map((f) => f.until),
    ),
  )
  const meeting: Meeting = {
    id: randomUUID(),
    createdAt: new Date(at).toISOString(),
    revision: s.revision,
    roster: roles(s),
    agenda: prepareDiscussion(s, at),
    deadline,
    decisions: {},
  }
  s.meetings = [meeting, ...s.meetings.slice(0, 29)]
  return meeting.id
}

type Project = Pick<Space, 'scheduled' | 'projectFacts' | 'check'>

function sharedUpdates(s: Project, at: number) {
  return (Object.keys(s.scheduled) as Role[]).map((role) => ({
    role,
    facts: approvedFor(s.projectFacts, role, at).map((f) => f.text),
  }))
}

export function prepareMeeting(s: Project, v: Viewer, at: number): Preparation {
  const updates = sharedUpdates(s, at)
  const own = updates.find((u) => u.role === v.role)!
  const { facts, questions, kind } = agendaFor(
    v.role,
    own.facts,
    s.check,
    updates,
  )
  return { facts, questions: [...new Set(questions)], kind }
}

export function prepareDiscussion(s: Project, at: number) {
  const updates = sharedUpdates(s, at)
  return updates.map(({ role, facts }) =>
    agendaFor(role, facts, s.check, updates),
  )
}

export function finish(
  s: DiscussionState,
  id: string,
  at: number,
  guide?: DiscussionGuide,
) {
  const m = pendingMeeting(s, id, at)
  if (!m?.agenda) return false
  m.record = discuss(m.agenda, s.check, guide)
  delete m.agenda
  return true
}

export function readMeeting(
  m: Meeting,
  s: Space,
  v: Viewer,
  at: number,
): Standup {
  const base = { id: m.id, createdAt: m.createdAt }
  if (
    !current(m, s, at) ||
    !authorized(v) ||
    // Only a demo has a simulated staging check. Never carry a simulated
    // approval into a proposal for a real Jira dependency.
    (v.mode === 'LIVE' &&
      (s.check !== 'pending' || m.record?.outcome === 'review')) ||
    !sameAudience(m, Object.keys(v.names) as Role[]) ||
    !Object.hasOwn(v.names, v.role)
  )
    return { ...base, status: 'outdated' }
  if (!m.record) return { ...base, status: 'pending' }
  const { outcome, discussion, recap, meeting } = m.record
  const work = (kind: Issue['kind']) => v.issues.find((i) => i.kind === kind)
  const shortcut = work('shortcut'),
    filters = work('filters')
  const review = outcome === 'review'
  const safe = outcome === 'samples' || review
  const steps: string[] = []
  let title: string
  if (isDependency(outcome) && (v.role === 'maya' || v.role === 'sam')) {
    const decision = dependencies[outcome]
    const backup = v.role === 'sam' && decision.backup && (shortcut ?? filters)
    title = backup
      ? 'Switch to independent work'
      : v.role === 'maya'
        ? decision.source
        : decision.target
    steps.push(
      'Check whether ' +
        work('search')!.key +
        ' still blocks ' +
        work('adapter')!.key +
        '.',
      decision.action,
    )
    if (backup) steps.push('Take ' + backup.key + ' · ' + backup.summary + '.')
  } else if (v.role === 'maya') {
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
  } else if (v.role === 'sam') {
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
    } else if (outcome === 'alternative') {
      // Only the current integrator's Jira read can supply a fallback item.
      // A two-issue installation can still plan useful work on the adapter.
      if (shortcut || filters) {
        title =
          v.mode === 'LIVE' || !shortcut
            ? 'Switch to independent work'
            : 'Switch to the keyboard shortcut'
        if (shortcut)
          steps.push('Take ' + shortcut.key + ' · ' + shortcut.summary + '.')
      } else {
        title = 'Prepare adapter error tests'
        steps.push(
          'Draft timeout and cancellation test cases without assuming a response format or cursor.',
        )
      }
      steps.push(
        'Keep the service disconnected until the API owner confirms the contract and verifies the target build.',
      )
    } else {
      title = 'Hold the adapter'
      steps.push(
        'Ask for the missing confirmation before starting integration.',
      )
    }
  } else {
    const own = new Set(meeting?.updates.find((u) => u.role === v.role)?.facts)
    if (own.has(facts.blocked) || own.has(facts.help)) {
      title = 'Clarify what would unblock your work'
      steps.push(
        'Describe the dependency and the smallest change that would let you continue.',
      )
    } else if (own.has(facts.ready)) {
      title = 'Arrange a review'
      steps.push('Prepare the change and the checks a reviewer should see.')
    } else if (own.has(facts.done)) {
      title = 'Confirm your handoff'
      steps.push('Pass along the result and check for remaining dependencies.')
    } else {
      title = safe
        ? 'Review the shared handoff'
        : 'Check the project dependency'
    }
    steps.push(
      isDependency(outcome)
        ? dependencies[outcome].action
        : safe
          ? 'Check whether sample responses are enough for your next task.'
          : 'Check which parts of your work can proceed independently of the adapter.',
    )
  }
  for (const item of meeting?.openQuestions ?? [])
    if (item.role === v.role) steps.push(item.question)
  const availability = meeting
    ? meeting.updates.flatMap(({ role, facts }) =>
        facts.map((text) => ({ role, text })),
      )
    : discussion
  for (const { role, text } of availability)
    if (text.startsWith('Unavailable'))
      steps.push(
        (role === v.role
          ? 'Keep your time free. '
          : 'Plan around ' + v.names[role] + '’s availability. ') + text,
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
    meeting,
    plan: {
      id: planId,
      title,
      steps,
      decision: approved?.planId === planId ? approved.value : 'proposed',
    },
  }
}
