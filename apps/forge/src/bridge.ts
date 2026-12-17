import { isVoiceControl } from '../../../libs/common/voice'
import { randomUUID } from 'node:crypto'
import type { Action } from '../../../libs/common/contract'
import {
  commandMac,
  jiraBindingId,
  jiraRoster,
  readBridgeKey,
  readJiraBinding,
} from '../../../libs/common/jira'

import { handoffId } from '../../../libs/common/jira-handoff'
import { selectedWork } from './picker'
import { emptyBoard, isRecord, isText, readBoard, type Reader } from './issues'
export type Context = {
  installationId: string
  cloudId: string
  actor: string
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
  'forgetPersonal',
  'context',
  'timeZone',
  'colleague',
  'deleteConversation',
  'history',
])

function readOperation(payload: unknown) {
  if (!isRecord(payload)) throw new Error('Invalid command')
  const { method, path, body } = payload
  if (
    method === 'POST' &&
    (path === '/api/call-controls' || path === '/api/voice-link') &&
    isRecord(body)
  )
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
  const key = readBridgeKey(secret)
  const selected =
    binding === 'discover'
      ? selectedWork(
          isRecord(payload) ? payload.selection : undefined,
          key,
          context,
        )
      : undefined
  if (!selected && isRecord(payload) && payload.selection !== undefined)
    throw Error('Unexpected selection')
  const config = selected?.config ?? readJiraBinding(binding)
  const { installationId, cloudId, actor } = context
  const roster = jiraRoster(config)
  const role = selected?.role ?? roster.find((p) => p.accountId === actor)?.role
  if (!role || !installationId || cloudId !== config.cloudId)
    throw new Error('Invalid installation')
  // Playback controls never need Jira data. Reuse the authenticated binding.
  const board =
    operation.path === '/api/call-controls'
      ? emptyBoard(roster)
      : await readBoard(config, roster, role, read, selected?.expected)
  const json = JSON.stringify({
    installationId,
    cloudId,
    actor,
    role,
    bindingId: selected ? handoffId(selected.handoff) : jiraBindingId(config),
    handoff: selected?.handoff,
    ...operation,
    ...board,
    issuedAt: Date.now(),
    nonce: randomUUID(),
  })
  return {
    json,
    signature: commandMac(key, json).toString('base64'),
    accessLost: operation.path !== '/api/call-controls' && !board.issues.length,
  }
}

// Only a validated refusal from our API is suitable for display. Never forward gateway diagnostics.
export async function readRemoteResponse(
  response: Pick<Response, 'status' | 'ok' | 'json'>,
  accessLost = false,
) {
  if (response.ok) {
    const result: unknown = await response.json()
    if (isRecord(result) && isText(result.voiceLink, 512)) {
      const url = new URL(result.voiceLink)
      if (
        url.protocol === 'https:' &&
        /^#[\w-]{43}$/.test(url.hash) &&
        url.origin + '/voice/' + url.hash === result.voiceLink
      )
        return { voiceLink: result.voiceLink }
      throw new Error('Invalid voice page')
    }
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
      return { message: error.message, ...(accessLost && { refresh: true }) }
  }
  if (response.status === 503)
    return {
      refresh: true,
      message:
        'Workspace unavailable. Check the latest state before trying again.',
    }
  throw new Error('Unable to validate the remote response')
}
