import type { Issue, Role } from '../../../libs/common/contract'
import type { JiraBinding, JiraParticipant } from '../../../libs/common/jira'

export type Reader = (key: string, delegate?: string) => Promise<unknown>

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isText(value: unknown, max: number): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= max
}

// Missing links and an explicit empty list have different meanings. Use the
// same rule when sealing the choice and when reading a previously chosen task.
function allowsBackup(link: unknown) {
  if (
    !isRecord(link) ||
    !isText(link.id, 64) ||
    !isRecord(link.type) ||
    !isText(link.type.outward, 256)
  )
    return false
  if (isRecord(link.inwardIssue))
    return (
      link.outwardIssue === undefined &&
      isText(link.inwardIssue.id, 64) &&
      link.type.outward.trim().toLowerCase() !== 'blocks'
    )
  return (
    link.inwardIssue === undefined &&
    isRecord(link.outwardIssue) &&
    isText(link.outwardIssue.id, 64)
  )
}

export function parseIssue(
  raw: unknown,
  key: string,
  kind: Issue['kind'],
  owner: string,
) {
  if (
    !isRecord(raw) ||
    raw.key !== key ||
    !isText(raw.id, 64) ||
    !isRecord(raw.fields)
  )
    return
  const { summary, status, assignee, issuelinks } = raw.fields
  if (
    !isText(summary, 512) ||
    !isRecord(status) ||
    !isText(status.name, 128) ||
    !isRecord(assignee) ||
    assignee.accountId !== owner ||
    assignee.active === false
  )
    return
  const issue: Issue = { key, kind, summary, status: status.name }
  const name = isText(assignee.displayName, 256)
    ? assignee.displayName
    : undefined
  const links: unknown[] = Array.isArray(issuelinks) ? issuelinks : []
  const isDone =
    isRecord(status.statusCategory) && status.statusCategory.key === 'done'
  const backupEligible =
    !isDone && Array.isArray(issuelinks) && links.every(allowsBackup)
  return { issue, name, links, id: raw.id, isDone, backupEligible }
}

export async function readDependency(
  config: JiraBinding,
  read: Reader,
  delegate?: string,
) {
  const [api, adapter] = await Promise.all([
    read(config.search, delegate).then((r) =>
      parseIssue(r, config.search, 'search', config.maya),
    ),
    read(config.adapter, delegate).then((r) =>
      parseIssue(r, config.adapter, 'adapter', config.sam),
    ),
  ])
  if (!api || !adapter) return
  const linkId = blockingLinkId(api, adapter)
  if (linkId) return { api, adapter, linkId }
}

type LinkedIssue = { id: string; links: unknown[] }
export function blockingLinkId(api: LinkedIssue, adapter: LinkedIssue) {
  if (api.id === adapter.id) return
  // Jira's outward end must say "blocks". A generic link or the reverse direction is insufficient.
  const link = api.links.find(
    (l) =>
      isRecord(l) &&
      isText(l.id, 64) &&
      isRecord(l.type) &&
      l.type.outward === 'blocks' &&
      l.inwardIssue === undefined &&
      isRecord(l.outwardIssue) &&
      l.outwardIssue.id === adapter.id,
  )
  if (
    !isRecord(link) ||
    !adapter.links.some(
      (l) =>
        isRecord(l) &&
        l.id === link.id &&
        isRecord(l.type) &&
        l.type.outward === 'blocks' &&
        l.outwardIssue === undefined &&
        isRecord(l.inwardIssue) &&
        l.inwardIssue.id === api.id,
    )
  )
    return
  return link.id
}

export function emptyBoard(roster: JiraParticipant[]) {
  const names = Object.fromEntries(
    roster.map((p) => [p.role, p.placeholder]),
  ) as Record<Role, string>
  return { issues: [] as Issue[], names }
}

// Only the caller can answer a Forge consent prompt. Preserve the SDK signal
// on viewer reads. Denied issues and peers without access still hide the board.
function unavailableIssue(error: unknown) {
  if (error instanceof Error && error.name === 'NEEDS_AUTHENTICATION_ERR')
    throw error
  return undefined
}

export async function readBoard(
  config: JiraBinding,
  roster: JiraParticipant[],
  role: Role,
  read: Reader,
  expected?: { searchId: string; adapterId: string; shortcutId?: string },
) {
  const empty = emptyBoard(roster)
  const readOwn = (key: string) => read(key).catch(unavailableIssue)
  const own = await readDependency(config, readOwn)
  if (
    !own ||
    (expected &&
      (own.api.isDone ||
        own.adapter.isDone ||
        own.api.id !== expected.searchId ||
        own.adapter.id !== expected.adapterId))
  )
    return empty

  // Check the same work and blocking relationship as each participant. Bound
  // concurrent reads even when an organizer configures a large team.
  const viewer = roster.find((participant) => participant.role === role)
  const peers = roster.filter(
    (participant) => participant.accountId !== viewer?.accountId,
  )
  const batch = 4
  for (let i = 0; i < peers.length; i += batch) {
    const views = await Promise.all(
      peers
        .slice(i, i + batch)
        .map((peer) =>
          readDependency(config, read, peer.accountId).catch(() => undefined),
        ),
    )
    if (
      views.some(
        (peer) =>
          !peer ||
          (expected && (peer.api.isDone || peer.adapter.isDone)) ||
          own.linkId !== peer.linkId ||
          own.api.id !== peer.api.id ||
          own.adapter.id !== peer.adapter.id ||
          own.api.issue.status !== peer.api.issue.status ||
          own.adapter.issue.status !== peer.adapter.issue.status,
      )
    )
      return empty
  }
  // Only the viewer's issue fields are sent to Mesiteia. The organizer's
  // labels for other teammates are available after all access checks pass.
  const { names } = empty
  // In solo mode the same display name would make both assistants look
  // identical. Only label them with keys after confirming the whole link.
  const solo = config.maya === config.sam
  names.maya = (!solo && own.api.name) || own.api.issue.key
  names.sam = (!solo && own.adapter.name) || own.adapter.issue.key
  for (const member of roster) if (member.name) names[member.role] = member.name
  const issues = [own.api.issue, own.adapter.issue]
  if (role === 'sam') {
    const alternatives = await Promise.all(
      (['filters', 'shortcut'] as const).map(async (kind) => {
        const key = config[kind]
        if (key) return parseIssue(await readOwn(key), key, kind, config.sam)
      }),
    )
    for (const alternative of alternatives)
      if (
        alternative &&
        !alternative.isDone &&
        (!expected ||
          (alternative.id === expected.shortcutId &&
            alternative.backupEligible))
      )
        issues.push(alternative.issue)
  }
  return { issues, names }
}
