import { createHash, createHmac, randomUUID } from 'node:crypto'

type Role = 'maya' | 'sam'
type Kind = 'search' | 'adapter' | 'filters' | 'shortcut'
type Issue = { kind: Kind; key: string; summary: string; status: string }
type Config = {
  cloudId: string
  maya: string
  sam: string
  search: string
  adapter: string
  filters?: string
  shortcut?: string
}

type Context = { installationId: string; cloudId: string; actor: string }
type Reader = (key: string, delegate?: string) => Promise<unknown>

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown, max: number): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= max
}

function readConfig(value: string): Config {
  const config: unknown = JSON.parse(value)
  if (
    !object(config) ||
    !text(config.cloudId, 128) ||
    !text(config.maya, 128) ||
    !text(config.sam, 128) ||
    config.maya === config.sam
  )
    throw new Error('Invalid participants')
  const keys = [config.search, config.adapter, config.filters, config.shortcut].filter(
    (key, i) => i < 2 || key !== undefined,
  )
  if (
    keys.some((key) => !text(key, 64) || !/^[A-Z][A-Z0-9_]*-[1-9]\d*$/.test(key)) ||
    new Set(keys).size !== keys.length ||
    new Set(keys.map((key) => String(key).split('-')[0])).size !== 1
  ) {
    throw new Error('Expected distinct issue keys in one project')
  }
  return config as Config
}

function parseIssue(raw: unknown, key: string, kind: Kind, owner: string) {
  if (!object(raw) || raw.key !== key || !text(raw.id, 64) || !object(raw.fields)) return
  const { summary, status, assignee, issuelinks } = raw.fields
  if (
    !text(summary, 512) ||
    !object(status) ||
    !text(status.name, 128) ||
    !object(assignee) ||
    assignee.accountId !== owner ||
    assignee.active === false
  )
    return
  const issue: Issue = { key, kind, summary, status: status.name }
  const name = text(assignee.displayName, 256) ? assignee.displayName : undefined
  const links: unknown[] = Array.isArray(issuelinks) ? issuelinks : []
  return { issue, name, links, id: raw.id }
}

async function pair(config: Config, read: Reader, delegate?: string) {
  const [api, adapter] = await Promise.all([
    read(config.search, delegate).then((r) => parseIssue(r, config.search, 'search', config.maya)),
    read(config.adapter, delegate).then((r) => parseIssue(r, config.adapter, 'adapter', config.sam)),
  ])
  if (!api || !adapter) return
  // Jira's outward end must say "blocks". A generic link or the reverse direction is insufficient.
  const link = api.links.find(
    (l) =>
      object(l) &&
      text(l.id, 64) &&
      object(l.type) &&
      l.type.outward === 'blocks' &&
      object(l.outwardIssue) &&
      l.outwardIssue.id === adapter.id,
  )
  if (
    !object(link) ||
    !adapter.links.some(
      (l) => object(l) && l.id === link.id && object(l.inwardIssue) && l.inwardIssue.id === api.id,
    )
  )
    return
  return { api, adapter, linkId: link.id }
}

async function snapshot(config: Config, role: Role, read: Reader) {
  const names = { maya: 'API owner', sam: 'Integrator' }
  const empty = { issues: [] as Issue[], names }
  const [own, peer] = await Promise.all([
    pair(config, read),
    pair(config, read, config[role === 'maya' ? 'sam' : 'maya']),
  ]).catch(() => [])
  if (
    !own ||
    !peer ||
    own.linkId !== peer.linkId ||
    own.api.id !== peer.api.id ||
    own.adapter.id !== peer.adapter.id ||
    own.api.issue.status !== peer.api.issue.status ||
    own.adapter.issue.status !== peer.adapter.issue.status
  )
    return empty
  // The peer's issue text never enters the viewer's projection.
  const issues = [own.api.issue, own.adapter.issue]
  if (role === 'sam') {
    const alternatives = await Promise.all(
      (['filters', 'shortcut'] as const).map(async (kind) => {
        const key = config[kind]
        if (key) return parseIssue(await read(key).catch(() => undefined), key, kind, config.sam)
      }),
    )
    for (const alternative of alternatives) if (alternative) issues.push(alternative.issue)
  }
  return { issues, names: { maya: own.api.name ?? names.maya, sam: own.adapter.name ?? names.sam } }
}

export async function signCommand(
  payload: unknown,
  context: Context,
  binding: string,
  secret: string,
  read: Reader,
) {
  if (!object(payload)) throw new Error('Invalid command')
  const { method, path, body } = payload
  const action =
    method === 'POST' &&
    path === '/api/action' &&
    object(body) &&
    text(body.type, 64) &&
    [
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
    ].includes(body.type)
  if (!action && !(method === 'GET' && path === '/api/state' && body === undefined))
    throw new Error('Unsupported command')
  const config = readConfig(binding)
  const { installationId, cloudId, actor } = context
  const role = actor === config.maya ? 'maya' : actor === config.sam ? 'sam' : undefined
  const key = Buffer.from(secret, 'base64')
  if (
    !role ||
    !installationId ||
    cloudId !== config.cloudId ||
    key.length !== 32 ||
    key.toString('base64') !== secret
  ) {
    throw new Error('Invalid installation')
  }
  const bindingId = createHash('sha256')
    .update(
      JSON.stringify([
        cloudId,
        config.maya,
        config.sam,
        config.search,
        config.adapter,
        config.filters,
        config.shortcut,
      ]),
    )
    .digest('hex')
  const board = await snapshot(config, role, read)
  const json = JSON.stringify({
    installationId,
    cloudId,
    actor,
    role,
    bindingId,
    method,
    path,
    body,
    ...board,
    issuedAt: Date.now(),
    nonce: randomUUID(),
  })
  const signature = createHmac('sha256', key)
    .update('POST\n/forge/commands\n')
    .update(json)
    .digest('base64')
  return { json, signature }
}
