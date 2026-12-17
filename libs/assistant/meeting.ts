import { questions, type ColleagueTopic } from '../common/colleagues'
import type { Role, State } from '../common/contract'
import type {
  MeetingSummary,
  MeetingTurn,
  Preparation,
} from '../common/meeting'
import { answerQuestion } from './answers'
import { facts } from './memory'
import {
  dependencies,
  dependencyOutcome,
  handoffKind,
  isDependency,
  type DependencyOutcome,
} from './dependency'
import { validGuide, type DiscussionGuide } from './meeting-model'

type Question = {
  from: Role
  to: Role
  topic: ColleagueTopic
  clarify?: boolean
}
export type AgendaEntry = Preparation & { role: Role; prompts: Question[] }
export type Outcome =
  | DependencyOutcome
  | 'conflict'
  | 'wait'
  | 'alternative'
  | 'samples'
  | 'review'
  | 'risk'

// Only projected statements can enter preparation. Never include a person's
// private reasons, another assistant's inbox or the original note object.
export function agendaFor(
  role: Role,
  approved: string[],
  check: State['check'],
  updates: MeetingSummary['updates'],
): AgendaEntry {
  const prompts: Question[] = []
  const ask = (to: Role, topic: ColleagueTopic) =>
    prompts.push({ from: role, to, topic })
  const kind = handoffKind(updates)
  if (kind === 'general') {
    if (role === 'maya') {
      for (const member of updates)
        if (member.role !== role) ask(member.role, 'status')
    } else ask('maya', 'status')
    if (approved.includes(facts.done) && role === 'maya') ask('sam', 'blockers')
  } else if (role === 'maya') {
    ask('sam', 'adapter')
    for (const { role: member } of updates)
      if (member !== 'maya' && member !== 'sam') ask(member, 'status')
  } else if (role === 'sam') {
    ask('maya', 'format')
    ask('maya', 'cursor')
    if (check !== 'passed') ask('maya', 'staging')
  } else {
    if (approved.some((f) => f === facts.blocked || f === facts.help))
      ask('maya', 'blockers')
    else ask('sam', 'adapter')
  }
  // A teammate who has finished can be a possible handoff partner. A
  // completed task is not a promise that they can take on another one.
  const needsHandoff = approved.some(
    (f) => f === facts.blocked || f === facts.help || f === facts.ready,
  )
  if (needsHandoff) {
    const partner = updates.find(
      (u) =>
        u.role !== role &&
        u.facts.includes(facts.done) &&
        !u.facts.some(
          (f) =>
            f === facts.blocked ||
            f === facts.help ||
            f === facts.working ||
            f === facts.risk,
        ),
    )
    if (partner) ask(partner.role, 'availability')
  }
  return {
    role,
    kind,
    facts: approved,
    questions: prompts.map((q) => questions[q.topic]),
    prompts,
  }
}

function resolve(
  updates: MeetingSummary['updates'],
  check: State['check'],
): Outcome {
  if (handoffKind(updates) === 'general') return dependencyOutcome(updates)
  const contract = new Set(updates.find((u) => u.role === 'maya')?.facts)
  const adapter = new Set(updates.find((u) => u.role === 'sam')?.facts)
  const cursorChange =
    contract.has(facts.moving) || contract.has(facts.unsettled)
  if (updates.some((u) => u.facts.includes(facts.risk))) return 'risk'
  if (
    (contract.has(facts.stable) && contract.has(facts.changing)) ||
    (contract.has(facts.fixed) && cursorChange) ||
    (adapter.has(facts.mock) && adapter.has(facts.noMock))
  )
    return 'conflict'
  // A direct blocker on either side of the pair can override even stable samples.
  const progress = dependencyOutcome(updates)
  if (
    progress === 'blocked' ||
    progress === 'stalled' ||
    progress === 'discrepancy'
  )
    return progress
  if (contract.has(facts.changing) || cursorChange) return 'alternative'
  if (
    !contract.has(facts.stable) ||
    !contract.has(facts.fixed) ||
    !adapter.has(facts.mock)
  )
    return 'wait'
  return check === 'passed' ? 'review' : 'samples'
}

function recapFor(
  outcome: Outcome,
  check: State['check'],
  agenda: AgendaEntry[],
) {
  if (isDependency(outcome)) return dependencies[outcome].recap
  const willChange = agenda.some(
    (entry) => entry.role === 'maya' && entry.facts.includes(facts.moving),
  )
  return {
    risk: 'Check the deployed version before any integration work.',
    conflict:
      'The updates disagree. Confirm the contract before starting the adapter.',
    alternative: willChange
      ? 'The contract is changing. Leave the adapter on hold and work independently.'
      : 'The contract may change. Leave the adapter on hold and work independently.',
    wait: 'One dependency is still unconfirmed. Keep the adapter on hold and ask for clarification.',
    review:
      'The simulated v2 check on staging build 184 passed. A person can now review the connection.',
    samples:
      'The format and cursor are stable. Work can start with sample data. ' +
      (check === 'wrong-build'
        ? 'Build 183 does not verify build 184.'
        : 'The live connection still needs verification.'),
  }[outcome]
}

function coordinate(
  outcome: Outcome,
  check: State['check'],
  meeting: MeetingSummary,
) {
  const steps: Record<Exclude<Outcome, DependencyOutcome>, string[]> = {
    risk: [
      'Pause integration until the deployed version is identified.',
      'Check the deployment first, then repeat the staging test on the intended target.',
    ],
    conflict: [
      'Keep the adapter on hold while the reports disagree.',
      'Compare the conflicting reports against the same contract version.',
    ],
    alternative: [
      'Use the time for independent work until the contract is settled.',
      'Confirm the format and cursor before sharing replacement samples.',
    ],
    wait: [
      'Keep the adapter on hold while we check the missing information.',
      'Revisit the handoff when the open questions have answers.',
    ],
    samples: [
      'Start with sample responses and keep the live service disconnected.',
      check === 'wrong-build'
        ? 'Repeat the check on the intended staging build before review.'
        : 'Verify pagination on staging before reviewing the live connection.',
    ],
    review: [
      'Compare the sample responses with the verified staging behavior.',
      'Have a person review the simulated result before deciding whether to connect.',
    ],
  }
  const actions = isDependency(outcome)
    ? [dependencies[outcome].action]
    : steps[outcome]
  if (
    meeting.updates.some((u) =>
      u.facts.some((f) => f.startsWith('Unavailable')),
    )
  )
    actions.push('Choose a handoff time outside the reported absences.')
  return actions
}

const workStatus: string[] = [
  facts.ready,
  facts.working,
  facts.blocked,
  facts.help,
  facts.done,
]

// A contradiction is a question for the owner. Keep unrelated evidence
// available instead of repeating both sides as confirmed in the summary.
function reconcile(approved: string[]) {
  const pending = new Set<string>()
  const visible = new Set(approved)
  for (const group of [
    [facts.stable, facts.changing],
    [facts.fixed, facts.moving, facts.unsettled],
    [facts.mock, facts.noMock],
    workStatus,
  ]) {
    const claims = group.filter((fact) => visible.has(fact))
    if (claims.length < 2) continue
    const { followUp } = answerQuestion('status', new Set(claims))
    if (!followUp) continue
    pending.add(followUp)
    for (const claim of claims) visible.delete(claim)
  }
  return { pending, visible }
}

// Keep one clarification per topic and recipient. A later participant
// can rely on a previous answer, including a decision to leave it open.
function introduce(
  speaker: AgendaEntry,
  ranked: Question[],
  discussion: MeetingTurn[],
  meeting: MeetingSummary,
) {
  const { role, facts: approved } = speaker
  const contributions = new Set(approved)
  const { pending, visible } = reconcile(approved)
  const available = [...visible].filter((f) => f.startsWith('Unavailable'))
  const update = [...visible].filter((f) => !available.includes(f))
  const headline = update.filter(
    (item) => item === facts.risk || workStatus.includes(item),
  )
  const first = headline.join(' ') || update[0]
  const opening =
    speaker.kind === 'general'
      ? 'I have no confirmed work update.'
      : role === 'maya'
        ? 'I have no confirmed search update.'
        : role === 'sam'
          ? 'I have no confirmed adapter update.'
          : 'I have no confirmed work update.'
  discussion.push({
    role,
    phase: 'update',
    text: [first ?? opening, ...available].join(' '),
  })
  const asked = new Set<ColleagueTopic>()
  for (const { from, to, topic, clarify } of ranked) {
    if (to !== role || asked.has(topic)) continue
    asked.add(topic)
    const reply = answerQuestion(topic, contributions)
    const { answer, followUp } = reply.followUp
      ? reply
      : answerQuestion(topic, visible)
    // A planned prompt drops away when the update already answered it.
    if (!clarify && !followUp && (answer === first || topic === 'status'))
      continue
    discussion.push(
      { role: from, phase: 'clarify', text: questions[topic] },
      { role, phase: 'clarify', text: answer },
    )
    if (followUp) pending.add(followUp)
  }
  for (const question of pending) meeting.openQuestions.push({ role, question })
  meeting.updates.push({ role, facts: [...visible] })
}

function planReason(outcome: Outcome, updates: MeetingSummary['updates']) {
  const contract = updates.find((u) => u.role === 'maya')?.facts ?? []
  const adapter = updates.find((u) => u.role === 'sam')?.facts ?? []
  switch (outcome) {
    case 'samples':
      return 'The format and cursor are stable, and the adapter owner can use samples.'
    case 'alternative':
      return contract
        .filter(
          (f) =>
            f === facts.moving || f === facts.unsettled || f === facts.changing,
        )
        .join(' ')
    case 'wait':
      if (adapter.includes(facts.noMock)) return facts.noMock
      if (!contract.includes(facts.stable))
        return 'The response format still needs confirmation.'
      if (!contract.includes(facts.fixed))
        return 'The pagination cursor still needs confirmation.'
      return 'The adapter owner has not confirmed access to usable samples.'
    case 'risk':
      return facts.risk
  }
}

export function discuss(
  agenda: AgendaEntry[],
  check: State['check'],
  guide?: DiscussionGuide,
) {
  const prompts = agenda.flatMap((entry) => entry.prompts)
  const directions =
    guide && validGuide(guide, prompts.length) ? guide : undefined
  const ranked = directions
    ? directions.order.map((i) => ({
        ...prompts[i],
        clarify: directions.clarify.includes(i),
      }))
    : prompts
  const speakers = new Set([
    ...ranked.map((q) => q.to),
    ...agenda.map((a) => a.role),
  ])
  const discussion: MeetingTurn[] = []
  const meeting: MeetingSummary = {
    updates: [],
    coordination: [],
    openQuestions: [],
  }
  for (const role of speakers) {
    const speaker = agenda.find((entry) => entry.role === role)
    if (speaker) introduce(speaker, ranked, discussion, meeting)
  }

  const outcome = resolve(agenda, check)
  const recap = recapFor(outcome, check, agenda)
  meeting.coordination = coordinate(outcome, check, meeting)
  const reason = planReason(outcome, meeting.updates)
  if (reason) meeting.reason = reason
  const focus = directions?.focus
  const absence = meeting.updates.some((u) =>
    u.facts.some((f) => f.startsWith('Unavailable')),
  )
  const jointQuestion =
    focus === 'availability' && absence
      ? 'How can we time the handoff around these absences?'
      : focus === 'blocking' || outcome === 'risk' || outcome === 'conflict'
        ? 'What needs to be resolved first?'
        : 'Given these updates, what can move ahead together?'
  discussion.push(
    {
      role: 'maya',
      phase: 'sync',
      text: jointQuestion,
    },
    ...meeting.coordination.map((text, i): MeetingTurn => ({
      role: i % 2 === 0 ? 'sam' : 'maya',
      phase: 'sync',
      text,
    })),
  )
  if (outcome === 'risk' || outcome === 'deployment') {
    meeting.openQuestions.unshift({
      role: 'maya',
      question: 'Which version is actually running on staging?',
    })
  } else if (outcome === 'alternative') {
    meeting.openQuestions.push({
      role: 'maya',
      question: 'When can the team review a revised contract?',
    })
  } else if (
    outcome === 'samples' &&
    !meeting.openQuestions.some((q) => q.question === questions.staging)
  ) {
    meeting.openQuestions.push({
      role: 'maya',
      question: 'When will the target staging build be checked?',
    })
  }
  for (const { role, facts: approved } of meeting.updates) {
    const blocked =
      approved.includes(facts.blocked) || approved.includes(facts.help)
    const ready = approved.includes(facts.ready)
    const done = approved.includes(facts.done)
    const issue = blocked
      ? 'What would unblock your task, and who can help?'
      : ready
        ? 'Who can review your work before the handoff?'
        : done
          ? 'Who needs a handoff now that the task is complete?'
          : undefined
    if (issue) {
      meeting.openQuestions.push({ role, question: issue })
      const action = blocked
        ? 'Identify help for the blocked task before relying on it.'
        : ready
          ? 'Find a reviewer for the work awaiting review.'
          : 'Confirm who needs the completed work next.'
      if (!meeting.coordination.includes(action)) {
        discussion.push({ role, phase: 'sync', text: action })
        meeting.coordination.push(action)
      }
    }
  }
  for (const { role } of meeting.updates) {
    const pending = meeting.openQuestions.filter((q) => q.role === role)
    if (pending.length) {
      discussion.push({
        role,
        phase: 'handoff',
        text:
          'For my owner to confirm — ' +
          pending.map((q) => q.question).join(' '),
      })
    }
  }
  if (!meeting.openQuestions.length)
    discussion.push({
      role: 'sam',
      phase: 'handoff',
      text: isDependency(outcome)
        ? 'Each owner can review the proposed next step.'
        : 'The next step is a personal decision. Keep the service disconnected until review.',
    })
  return { outcome, recap, meeting, discussion }
}
