import { sameProject } from '../../../libs/common/jira-handoff'
import { isRecord } from './issues'

export const limit = 20
export const openAssignments =
  'assignee = currentUser() AND statusCategory != Done'
export const assignedQuery = openAssignments + ' ORDER BY updated DESC'

// The picker and Rovo only follow one hop. Link previews identify candidates
// for a fresh caller-scoped query but never establish visibility by themselves.
export function blockingLinks(
  byKey: ReadonlyMap<string, { links: unknown[] }>,
) {
  const links = new Map<string, [string, string]>()
  const related = new Set<string>()
  let more = false
  for (const [key, { links: edges }] of byKey) {
    for (const link of edges) {
      if (
        !isRecord(link) ||
        !isRecord(link.type) ||
        link.type.outward !== 'blocks'
      )
        continue
      const other = link.outwardIssue ?? link.inwardIssue
      if (!isRecord(other) || !sameProject(key, other.key) || other.key === key)
        continue
      const pair: [string, string] = link.outwardIssue
        ? [key, other.key]
        : [other.key, key]
      if (links.size >= limit && !links.has(pair.join('/'))) {
        more = true
        break
      }
      links.set(pair.join('/'), pair)
      if (!byKey.has(other.key)) related.add(other.key)
    }
  }
  return { links, related, more }
}
