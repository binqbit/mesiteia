import api, { route } from '@forge/api'
import { isIssueKey } from '../../../libs/common/jira'
import { blockingLinkId, isRecord, isText } from './issues'
import { assignedQuery, blockingLinks, limit, openAssignments } from './links'

type Handoff = { blocker: string; blocked: string; myIssue: string }

// Rank only verified links. A task with work on both sides is a useful
// conversation to have first. Otherwise show the widest downstream effect.
function firstCheck(assigned: Iterable<string>, pairs: Handoff[]) {
  const checks = [...assigned].map((issue) => {
    const dependsOn = pairs
      .filter((p) => p.blocked === issue)
      .map((p) => p.blocker)
    const neededBy = pairs
      .filter((p) => p.blocker === issue)
      .map((p) => p.blocked)
    return { issue, dependsOn, neededBy }
  })
  const middle = (item: (typeof checks)[number]) =>
    Number(item.dependsOn.length > 0 && item.neededBy.length > 0)
  return checks.sort(
    (a, b) =>
      middle(b) - middle(a) ||
      b.neededBy.length - a.neededBy.length ||
      b.dependsOn.length - a.dependsOn.length ||
      a.issue.localeCompare(b.issue),
  )[0]
}

async function visibleIssues(
  jql: string,
  count: number,
  expected?: ReadonlySet<string>,
) {
  const response = await api
    .asUser()
    .requestJira(
      route`/rest/api/3/search/jql?jql=${jql}&maxResults=${count}&fields=key,issuelinks`,
      { method: 'GET', signal: AbortSignal.timeout(4000) },
    )
  if (!response.ok) throw Error('Search unavailable')
  const body: unknown = await response.json()
  if (!isRecord(body) || !Array.isArray(body.issues))
    throw Error('Invalid search result')
  const items = new Map<string, { id: string; links: unknown[] }>()
  for (const issue of body.issues.slice(0, count)) {
    if (
      !isRecord(issue) ||
      !isIssueKey(issue.key) ||
      (expected && !expected.has(issue.key)) ||
      items.has(issue.key) ||
      !isText(issue.id, 64) ||
      !isRecord(issue.fields) ||
      !Array.isArray(issue.fields.issuelinks)
    )
      throw Error('Invalid issue')
    items.set(issue.key, { id: issue.id, links: issue.fields.issuelinks })
  }
  return {
    items,
    more:
      !!body.nextPageToken ||
      body.isLast === false ||
      body.issues.length > count,
  }
}

// This action has no app-level or delegated fallback. Jira resolves
// currentUser() from the invoking principal, never the model's input.
export async function handoffs(payload: unknown, context: unknown) {
  const unavailable = { unavailable: true }
  if (
    !isRecord(context) ||
    !isRecord(context.principal) ||
    !isText(context.principal.accountId, 128) ||
    context.actorAccountId !== undefined ||
    !isRecord(payload) ||
    !(payload.target === 'assigned' || isIssueKey(payload.target))
  )
    return unavailable
  try {
    const { target } = payload
    const owned =
      target === 'assigned'
        ? await visibleIssues(assignedQuery, limit)
        : await visibleIssues(
            openAssignments + ' AND key = ' + target,
            1,
            new Set([target]),
          )
    const { links, related, more } = blockingLinks(owned.items)
    let partial = owned.more || more
    const visible = new Map(owned.items)
    if (related.size) {
      const linked = await visibleIssues(
        'key in (' +
          [...related].join(',') +
          ') AND statusCategory != Done AND assignee IS NOT EMPTY',
        related.size,
        related,
      )
      partial ||= linked.more
      for (const [key, issue] of linked.items) visible.set(key, issue)
    }
    // Link previews can include arbitrary text. Only return verified keys
    // and direction. No issue text, actor IDs, selection ticket or credentials.
    const pairs: Handoff[] = []
    for (const [blocker, blocked] of links.values()) {
      const from = visible.get(blocker),
        to = visible.get(blocked)
      if (from && to && blockingLinkId(from, to)) {
        const myIssue = owned.items.has(blocked) ? blocked : blocker
        pairs.push({ blocker, blocked, myIssue })
      }
    }
    if (!pairs.length) return { pairs, partial }
    return { pairs, partial, checkFirst: firstCheck(owned.items.keys(), pairs) }
  } catch {
    return unavailable
  }
}
