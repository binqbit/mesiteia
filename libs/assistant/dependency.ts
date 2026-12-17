import type { MeetingSummary } from '../common/meeting'
import { answerQuestion } from './answers'
import { facts } from './memory'

type Updates = MeetingSummary['updates']

// A Jira "blocks" link only tells us the direction. Even the issue title can
// be misleading. Specialize only when the owners shared contract evidence.
const contractFacts = new Set<string>([
  facts.stable,
  facts.changing,
  facts.fixed,
  facts.moving,
  facts.unsettled,
])

export function handoffKind(updates: Updates) {
  const api = updates.some(
    ({ role, facts: approved }) =>
      (role === 'maya' && approved.some((f) => contractFacts.has(f))) ||
      (role === 'sam' &&
        approved.some((f) => f === facts.mock || f === facts.noMock)),
  )
  return api ? 'api' : 'general'
}

// Personal recommendations can use the caller's Jira keys and independent
// task at read time. Shared decisions contain only approved, bounded wording.
export const dependencies = {
  unknown: {
    recap: 'The team has no confirmed handoff yet.',
    action: 'Agree on the result the next person needs before starting.',
    source: 'Clarify the handoff',
    target: 'Check the project dependency',
    backup: true,
  },
  underway: {
    recap: 'The first task is still in progress.',
    action: 'Agree on the smallest part that can be handed over early.',
    source: 'Plan a partial handoff',
    target: 'Find work you can start independently',
    backup: true,
  },
  blocked: {
    recap: 'A blocker needs attention before work can proceed.',
    action: 'Identify who can remove the blocker and agree on the next check.',
    source: 'Coordinate help',
    target: 'Clarify what would unblock your work',
    backup: true,
  },
  inspection: {
    recap: 'The first task is ready for review. Approval is still unconfirmed.',
    action:
      'Check the proposed result against the dependent task before approval.',
    source: 'Arrange a review',
    target: 'Review the proposed handoff',
    backup: false,
  },
  transfer: {
    recap:
      'The first owner reports completion. The handoff still needs confirmation.',
    action:
      'Confirm the result is available and meets the next task’s requirements.',
    source: 'Confirm your handoff',
    target: 'Verify the delivered work',
    backup: false,
  },
  stalled: {
    recap:
      'The first owner reports completion, but the next owner is still blocked.',
    action:
      'Compare the delivered result with what the next person is missing.',
    source: 'Check the missing handoff',
    target: 'Identify what is still missing',
    backup: true,
  },
  discrepancy: {
    recap: 'Work updates disagree. The handoff is unconfirmed.',
    action: 'Resolve the conflicting updates before relying on the handoff.',
    source: 'Reconcile the work updates',
    target: 'Reconcile the work updates',
    backup: true,
  },
  deployment: {
    recap: 'The deployed version needs verification.',
    action: 'Confirm the running version before relying on the deployment.',
    source: 'Verify the deployment',
    target: 'Wait for deployment verification',
    backup: true,
  },
}

export type DependencyOutcome = keyof typeof dependencies
export function isDependency(outcome: string): outcome is DependencyOutcome {
  return Object.hasOwn(dependencies, outcome)
}

export function dependencyOutcome(updates: Updates): DependencyOutcome {
  if (updates.some((u) => u.facts.includes(facts.risk))) return 'deployment'
  const source = new Set(updates.find((u) => u.role === 'maya')?.facts)
  const target = new Set(updates.find((u) => u.role === 'sam')?.facts)
  for (const status of [source, target]) {
    const answer = answerQuestion('status', status)
    if (answer.followUp && answer.evidence.length) return 'discrepancy'
  }
  const blocked = (values: Set<string>) =>
    values.has(facts.blocked) || values.has(facts.help)
  if (source.has(facts.done)) return blocked(target) ? 'stalled' : 'transfer'
  if (blocked(source) || blocked(target)) return 'blocked'
  if (source.has(facts.ready)) return 'inspection'
  if (source.has(facts.working)) return 'underway'
  return 'unknown'
}
