import { createHash, createHmac } from 'node:crypto'
import type { Role } from './contract'

export type JiraBinding = Record<
  'cloudId' | Role | 'search' | 'adapter',
  string
> &
  Partial<Record<'filters' | 'shortcut', string>>

function parseIdentifier(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value ||
    value.length > 128 ||
    /\s/.test(value)
  ) {
    throw new Error('Invalid Jira identifier')
  }
  return value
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
  const binding = { cloudId, maya, sam, search, adapter, filters, shortcut }
  if (Object.keys(config).some((key) => !Object.hasOwn(binding, key)))
    throw new Error('Unknown Jira binding field')
  return binding
}

// Keep the order stable. A new participant or issue set opens a different private workspace.
export function jiraBindingId(binding: JiraBinding): string {
  const { cloudId, maya, sam, search, adapter, filters, shortcut } = binding
  return createHash('sha256')
    .update(
      JSON.stringify([cloudId, maya, sam, search, adapter, filters, shortcut]),
    )
    .digest('hex')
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
