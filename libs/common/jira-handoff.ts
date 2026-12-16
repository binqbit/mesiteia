import { createHash } from 'node:crypto'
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
