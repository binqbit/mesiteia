import { createHash } from 'node:crypto'
import type { Action } from './contract'
import { isIssueKey } from './jira'

// A backup task belongs only to the integrator's view and never changes
// the identity of the dependency. A new assignee or reused key must do so.
export interface JiraHandoff {
  search: string
  adapter: string
  searchId: string
  adapterId: string
  maya: string
  sam: string
}

function digest(parts: string[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

export function participantId(account: string) {
  return digest(['jira-participant', account])
}

// The API combines this binding with the verified installation and site.
// Never reuse the notebook of a linked handoff, even for a solo rehearsal.
export function privateBindingId(actor: string) {
  return digest(['jira-private-assistant', actor])
}

const privateActions: ReadonlySet<string> = new Set<Action['type']>([
  'message',
  'save',
  'forget',
  'call',
  'end',
  'cancelTask',
  'forgetTask',
  'readConversation',
  'forgetChat',
  'forgetPersonal',
  'context',
  'timeZone',
  'deleteConversation',
  'history',
])

export function isPrivateAction(body: unknown) {
  return (
    !!body &&
    typeof body === 'object' &&
    'type' in body &&
    typeof body.type === 'string' &&
    privateActions.has(body.type)
  )
}

export function handoffId(pair: JiraHandoff) {
  return digest([
    'jira-handoff',
    pair.search,
    pair.adapter,
    pair.searchId,
    pair.adapterId,
    pair.maya,
    pair.sam,
  ])
}

export function sameProject(first: string, other: unknown): other is string {
  return isIssueKey(other) && first.split('-')[0] === other.split('-')[0]
}
