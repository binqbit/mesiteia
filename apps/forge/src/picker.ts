import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto'
import type {
  JiraChoice,
  JiraPair,
  JiraPicker,
} from '../../../libs/common/jira-picker'
import {
  isIssueKey,
  jiraRoster,
  readBridgeKey,
  type JiraBinding,
} from '../../../libs/common/jira'
import {
  participantId,
  sameProject,
  type JiraHandoff,
} from '../../../libs/common/jira-handoff'
import {
  isRecord,
  isText,
  parseIssue,
  readBoard,
  readDependency,
  type Reader,
} from './issues'
import type { Context } from './bridge'

const limit = 20
export const assignedQuery =
  'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC'
type Search = (jql: string, count: number) => Promise<unknown>
type Ticket = {
  search: string
  adapter: string
  searchId: string
  adapterId: string
  maya: string
  sam: string
  role: JiraPair['role']
  alternatives: [string, string][]
}

// Keep account IDs and alternative IDs out of the browser. Bind the selection
// to the resolver's identity. A ticket selects work, never grants Jira access.
function ticketKey(key: Buffer) {
  return createHmac('sha256', key).update('mesiteia/jira-picker/v1').digest()
}
function audience({ installationId, cloudId, actor }: Context) {
  if (!installationId || !cloudId || !actor) throw Error('Missing Jira context')
  return Buffer.from(JSON.stringify([installationId, cloudId, actor]))
}
function seal(value: Ticket, key: Buffer, context: Context) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', ticketKey(key), iv)
  cipher.setAAD(audience(context))
  const data = Buffer.concat([
    cipher.update(JSON.stringify(value)),
    cipher.final(),
  ])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url')
}

export function selectedWork(value: unknown, key: Buffer, context: Context) {
  if (
    !isRecord(value) ||
    !isText(value.ticket, 8192) ||
    !/^[\w-]+$/.test(value.ticket) ||
    Object.keys(value).some((k) => k !== 'ticket' && k !== 'shortcut')
  )
    throw Error('Select a Jira handoff')
  const sealed = Buffer.from(value.ticket, 'base64url')
  if (sealed.toString('base64url') !== value.ticket)
    throw Error('Invalid selection')
  const decipher = createDecipheriv(
    'aes-256-gcm',
    ticketKey(key),
    sealed.subarray(0, 12),
  )
  decipher.setAAD(audience(context))
  decipher.setAuthTag(sealed.subarray(12, 28))
  const raw = Buffer.concat([
    decipher.update(sealed.subarray(28)),
    decipher.final(),
  ])
  const ticket: Ticket = JSON.parse(raw.toString())
  const {
    search,
    adapter,
    searchId,
    adapterId,
    maya,
    sam,
    role,
    alternatives,
  } = ticket
  const shortcut = alternatives.find(
    ([candidate]) => candidate === value.shortcut,
  )
  if (
    ticket[role] !== context.actor ||
    (value.shortcut !== undefined && !shortcut)
  )
    throw Error('Invalid selection')
  const config: JiraBinding = {
    cloudId: context.cloudId,
    search,
    adapter,
    maya,
    sam,
    shortcut: shortcut?.[0],
  }
  const handoff: JiraHandoff = {
    search,
    adapter,
    searchId,
    adapterId,
    maya: participantId(maya),
    sam: participantId(sam),
  }
  return {
    config,
    role,
    handoff,
    expected: { searchId, adapterId, shortcutId: shortcut?.[1] },
  }
}

function candidate(raw: unknown) {
  if (!isRecord(raw) || !isIssueKey(raw.key) || !isRecord(raw.fields)) return
  const owner = raw.fields.assignee
  if (!isRecord(owner) || !isText(owner.accountId, 128)) return
  const item = parseIssue(raw, raw.key, 'search', owner.accountId)
  if (!item || item.isDone) return
  const { key, summary, status } = item.issue
  return {
    choice: { key, summary, status } satisfies JiraChoice,
    backupEligible: item.backupEligible,
    id: item.id,
    owner: owner.accountId,
    links: item.links,
    raw,
  }
}
type Candidate = NonNullable<ReturnType<typeof candidate>>
function page(raw: unknown, count: number) {
  if (!isRecord(raw) || !Array.isArray(raw.issues))
    throw Error('Missing Jira result')
  return {
    items: raw.issues
      .slice(0, count)
      .map(candidate)
      .filter((item): item is Candidate => !!item),
    more:
      !!raw.nextPageToken || raw.isLast === false || raw.issues.length > count,
  }
}

export async function discoverWork(
  context: Context,
  secret: string,
  search: Search,
  focus?: { key: string; id: string; read: Reader },
): Promise<JiraPicker> {
  const key = readBridgeKey(secret)
  audience(context)
  // A direct issue read works even when the assignment is older than the
  // recent-work page. Check the immutable ID too in case Jira reused a key.
  const first = focus
    ? page({ issues: [await focus.read(focus.key)] }, 1)
    : page(await search(assignedQuery, limit), limit)
  const owned = first.items.filter(
    (item) =>
      item.owner === context.actor &&
      (!focus || (item.choice.key === focus.key && item.id === focus.id)),
  )
  const byKey = new Map(owned.map((item) => [item.choice.key, item]))
  const links = new Map<string, [string, string]>()
  const related = new Set<string>()
  let more = first.more
  for (const { choice, links: edges } of owned) {
    for (const link of edges) {
      if (
        !isRecord(link) ||
        !isRecord(link.type) ||
        link.type.outward !== 'blocks'
      )
        continue
      const other = link.outwardIssue ?? link.inwardIssue
      if (
        !isRecord(other) ||
        !sameProject(choice.key, other.key) ||
        other.key === choice.key
      )
        continue
      const pair: [string, string] = link.outwardIssue
        ? [choice.key, other.key]
        : [other.key, choice.key]
      if (links.size >= limit && !links.has(pair.join('/'))) {
        more = true
        break
      }
      links.set(pair.join('/'), pair)
      if (!byKey.has(other.key)) related.add(other.key)
    }
  }
  // A second, bounded read runs as the viewer, never as the assignee. An
  // embedded link preview alone does not prove access to the linked issue.
  if (related.size) {
    const peers = page(
      await search('key in (' + [...related].join(',') + ')', related.size),
      related.size,
    )
    more ||= peers.more
    for (const item of peers.items)
      if (related.has(item.choice.key)) byKey.set(item.choice.key, item)
  }
  const pairs: JiraPair[] = []
  for (const [searchKey, adapterKey] of links.values()) {
    const api = byKey.get(searchKey),
      adapter = byKey.get(adapterKey)
    if (!api || !adapter || api.id === adapter.id) continue
    const binding = {
      cloudId: context.cloudId,
      search: searchKey,
      adapter: adapterKey,
      maya: api.owner,
      sam: adapter.owner,
    }
    if (!(await readDependency(binding, async (key) => byKey.get(key)?.raw)))
      continue
    for (const role of ['maya', 'sam'] as const) {
      if (binding[role] !== context.actor) continue
      const alternatives: Ticket['alternatives'] =
        role === 'sam'
          ? owned
              .filter(
                ({ choice, backupEligible }) =>
                  backupEligible &&
                  sameProject(searchKey, choice.key) &&
                  choice.key !== searchKey &&
                  choice.key !== adapterKey,
              )
              .map((item) => [item.choice.key, item.id])
          : []
      const ticket = seal(
        {
          ...binding,
          searchId: api.id,
          adapterId: adapter.id,
          role,
          alternatives,
        },
        key,
        context,
      )
      pairs.push({
        search: api.choice,
        adapter: adapter.choice,
        role,
        ticket,
        ...(api.owner === adapter.owner && { solo: true as const }),
      })
    }
  }
  if (focus && !more && pairs.length === 1 && !pairs[0]!.solo) {
    const { ticket } = pairs[0]!
    const { config, role, expected } = selectedWork({ ticket }, key, context)
    // Reuse the viewer's two fresh observations for this check only. The
    // subsequent signed workspace command still re-reads both participants.
    const board = await readBoard(
      config,
      jiraRoster(config),
      role,
      async (key, delegate) =>
        delegate ? focus.read(key, delegate) : byKey.get(key)?.raw,
      expected,
    )
    if (board.issues.length) return { mode: 'direct', ticket }
    pairs.length = 0
  }
  return {
    mode: 'select',
    ...(focus && { focused: true as const }),
    issues: owned.map(({ choice, backupEligible }) =>
      backupEligible ? { ...choice, backupEligible: true } : choice,
    ),
    pairs,
    more,
  }
}
