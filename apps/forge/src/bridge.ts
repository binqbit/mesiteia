import { isVoiceControl } from '../../../libs/common/voice'
import { randomUUID } from 'node:crypto'
import type { Action, Issue, Role } from '../../../libs/common/contract'
import {
  commandMac,
  jiraBindingId,
  jiraRoster,
  readBridgeKey,
  readJiraBinding,
  type JiraBinding,
  type JiraParticipant,
} from '../../../libs/common/jira'

type Context = { installationId: string; cloudId: string; actor: string }
type Reader = (key: string, delegate?: string) => Promise<unknown>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isText(value: unknown, max: number): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= max
}

function parseIssue(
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
  return { issue, name, links, id: raw.id, isDone }
}

async function readDependency(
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
  // Jira's outward end must say "blocks". A generic link or the reverse direction is insufficient.
  const link = api.links.find(
    (l) =>
      isRecord(l) &&
      isText(l.id, 64) &&
      isRecord(l.type) &&
      l.type.outward === 'blocks' &&
      isRecord(l.outwardIssue) &&
      l.outwardIssue.id === adapter.id,
  )
  if (
    !isRecord(link) ||
    !adapter.links.some(
      (l) =>
        isRecord(l) &&
        l.id === link.id &&
        isRecord(l.inwardIssue) &&
        l.inwardIssue.id === api.id,
    )
  )
    return
  return { api, adapter, linkId: link.id }
}

function emptyBoard(roster: JiraParticipant[]) {
  const names = Object.fromEntries(
    roster.map((p) => [p.role, p.placeholder]),
  ) as Record<Role, string>
  return { issues: [] as Issue[], names }
}

async function readBoard(
  config: JiraBinding,
  roster: JiraParticipant[],
  role: Role,
  read: Reader,
) {
  const empty = emptyBoard(roster)
  const own = await readDependency(config, read).catch(() => undefined)
  if (!own) return empty

  // Check the same work and blocking relationship as each participant. Bound
  // concurrent reads even when an organizer configures a large team.
  const peers = roster.filter((participant) => participant.role !== role)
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
  names.maya = own.api.name ?? names.maya
  names.sam = own.adapter.name ?? names.sam
  for (const member of roster) if (member.name) names[member.role] = member.name
  const issues = [own.api.issue, own.adapter.issue]
  if (role === 'sam') {
    const alternatives = await Promise.all(
      (['filters', 'shortcut'] as const).map(async (kind) => {
        const key = config[kind]
        if (key)
          return parseIssue(
            await read(key).catch(() => undefined),
            key,
            kind,
            config.sam,
          )
      }),
    )
    for (const alternative of alternatives)
      if (alternative && !alternative.isDone) issues.push(alternative.issue)
  }
  return { issues, names }
}

// Nest performs full action validation. Reject local-only actions before consulting Jira.
const allowedActions: ReadonlySet<string> = new Set<Action['type']>([
  'message',
  'save',
  'forget',
  'share',
  'withdraw',
  'standup',
  'decision',
  'schedule',
  'call',
  'end',
  'cancelTask',
  'forgetTask',
  'readConversation',
  'forgetChat',
  'context',
  'timeZone',
  'colleague',
  'deleteConversation',
  'history',
])

function readOperation(payload: unknown) {
  if (!isRecord(payload)) throw new Error('Invalid command')
  const { method, path, body } = payload
  if (method === 'POST' && path === '/api/call-controls' && isRecord(body))
    return { method, path, body }
  if (method === 'GET' && path === '/api/state' && body === undefined)
    return { method, path }
  if (
    method === 'POST' &&
    path === '/api/action' &&
    isRecord(body) &&
    isText(body.type, 64) &&
    allowedActions.has(body.type)
  )
    return { method, path, body }
  throw new Error('Unsupported command')
}

export async function signCommand(
  payload: unknown,
  context: Context,
  binding: string,
  secret: string,
  read: Reader,
) {
  const operation = readOperation(payload)
  const config = readJiraBinding(binding)
  const key = readBridgeKey(secret)
  const { installationId, cloudId, actor } = context
  const roster = jiraRoster(config)
  const role = roster.find((p) => p.accountId === actor)?.role
  if (!role || !installationId || cloudId !== config.cloudId)
    throw new Error('Invalid installation')
  // Playback controls never need Jira data. Reuse the authenticated binding.
  const board =
    operation.path === '/api/call-controls'
      ? emptyBoard(roster)
      : await readBoard(config, roster, role, read)
  const json = JSON.stringify({
    installationId,
    cloudId,
    actor,
    role,
    bindingId: jiraBindingId(config),
    ...operation,
    ...board,
    issuedAt: Date.now(),
    nonce: randomUUID(),
  })
  return { json, signature: commandMac(key, json).toString('base64') }
}

// Only a validated refusal from our API is suitable for display. Never forward gateway diagnostics.
export async function readRemoteResponse(
  response: Pick<Response, 'status' | 'ok' | 'json'>,
) {
  if (response.ok) {
    const result: unknown = await response.json()
    if (
      isRecord(result) &&
      Array.isArray(result.controls) &&
      result.controls.every(isVoiceControl)
    )
      return { controls: result.controls }
    if (
      isRecord(result) &&
      isRecord(result.state) &&
      result.state.mode === 'LIVE'
    )
      return result
  }
  if (response.status === 422) {
    const error: unknown = await response.json()
    if (
      isRecord(error) &&
      error.statusCode === 422 &&
      isText(error.message, 512)
    )
      return { message: error.message }
  }
  if (response.status === 503)
    return {
      message:
        'Workspace unavailable. Check the latest state before trying again.',
    }
  throw new Error('Unable to validate the remote response')
}
