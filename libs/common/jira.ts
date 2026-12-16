import { createHash, createHmac } from 'node:crypto'
import type { Role } from './contract'

export interface JiraBinding {
  cloudId: string
  maya: string
  sam: string
  search: string
  adapter: string
  filters?: string
  shortcut?: string
  members?: { accountId: string; name: string }[]
}

export interface JiraParticipant {
  role: Role
  accountId: string
  placeholder: string
  name?: string
}

export function jiraRoster(binding: JiraBinding): JiraParticipant[] {
  const roster: JiraParticipant[] = [
    { role: 'maya', accountId: binding.maya, placeholder: 'API owner' },
    { role: 'sam', accountId: binding.sam, placeholder: 'Integrator' },
  ]
  binding.members?.forEach(({ accountId, name }, index) => {
    roster.push({
      role: `member-${index + 1}`,
      accountId,
      name,
      placeholder: `Member ${index + 1}`,
    })
  })
  return roster
}

function parseIdentifier(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > 128 ||
    /[\s\p{Cc}]/u.test(value)
  ) {
    throw new Error('Invalid Jira identifier')
  }
  return value
}

function readMembers(source: unknown, accounts: Set<string>) {
  if (source === undefined) return
  if (!Array.isArray(source)) throw new Error('Expected Jira members')
  return source.map((item: unknown) => {
    if (
      !item ||
      typeof item !== 'object' ||
      Array.isArray(item) ||
      !('accountId' in item) ||
      !('name' in item) ||
      Object.keys(item).some((k) => k !== 'accountId' && k !== 'name')
    )
      throw new Error('Invalid Jira member')
    const accountId = parseIdentifier(item.accountId)
    if (accounts.has(accountId))
      throw new Error('Expected distinct Jira accounts')
    accounts.add(accountId)
    const name = item.name
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 256 ||
      /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)
    )
      throw new Error('Invalid Jira member name')
    return { accountId, name: name.trim() }
  })
}

export function isIssueKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 64 &&
    /^[A-Z][A-Z0-9_]*-[1-9]\d*$/.test(value)
  )
}

export function readJiraBinding(raw: string): JiraBinding {
  const source: unknown = JSON.parse(raw)
  if (!source || typeof source !== 'object' || Array.isArray(source))
    throw new Error('Invalid Jira binding')
  const config = source as Record<string, unknown>
  const { search, adapter, filters, shortcut } = config
  const cloudId = parseIdentifier(config.cloudId)
  const maya = parseIdentifier(config.maya)
  const sam = parseIdentifier(config.sam)
  if (maya === sam) throw new Error('Expected distinct Jira accounts')
  if (
    !isIssueKey(search) ||
    !isIssueKey(adapter) ||
    (filters !== undefined && !isIssueKey(filters)) ||
    (shortcut !== undefined && !isIssueKey(shortcut))
  )
    throw new Error('Invalid Jira issue key')
  const keys = [search, adapter, filters, shortcut].filter(
    (key) => key !== undefined,
  )
  if (
    new Set(keys).size !== keys.length ||
    new Set(keys.map((key) => key.split('-')[0])).size !== 1
  ) {
    throw new Error('Expected distinct issue keys in one project')
  }
  const members = readMembers(config.members, new Set([maya, sam]))
  const binding = {
    cloudId,
    maya,
    sam,
    search,
    adapter,
    filters,
    shortcut,
    members,
  }
  if (Object.keys(config).some((key) => !Object.hasOwn(binding, key)))
    throw new Error('Unknown Jira binding field')
  return binding
}

// Keep the order stable. A new participant or issue set opens a different private workspace.
export function jiraBindingId(binding: JiraBinding): string {
  const { cloudId, maya, sam, search, adapter, filters, shortcut } = binding
  // Role order is part of identity. A display label change alone preserves
  // the account's data. Do not change the original two-account workspace key.
  const identity: (string | undefined)[] = [
    cloudId,
    maya,
    sam,
    search,
    adapter,
    filters,
    shortcut,
  ]
  for (const member of binding.members ?? []) identity.push(member.accountId)
  return createHash('sha256').update(JSON.stringify(identity)).digest('hex')
}

export function readBridgeKey(secret: string): Buffer {
  const key = Buffer.from(secret, 'base64')
  if (key.length !== 32 || key.toString('base64') !== secret)
    throw new Error('Invalid bridge key')
  return key
}

export const forgePath = '/forge/commands'
export function commandMac(key: Buffer, body: string | Buffer): Buffer {
  return createHmac('sha256', key)
    .update('POST\n' + forgePath + '\n')
    .update(body)
    .digest()
}
