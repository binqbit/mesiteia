import { isVoiceControl, type VoiceControl } from '../../../libs/common/voice'
import {
  demoWorkspaces,
  type DemoWorkspace,
  type DemoSession,
} from '../../../libs/common/workspaces'
import type { Action, Result, Role } from '../../../libs/common/contract'

export class AccessError extends Error {}
export class SessionEnded extends AccessError {}
export const hosted = import.meta.env.VITE_FORGE === 'true'
export type RequestScope = { workspace: DemoWorkspace | null; role?: Role }

const accessMessage = 'Check Jira project access and Mesiteia settings, then try again.'
type Command = Action & { requestId: string }
type ErrorResponse = { message: string }

function isErrorResponse(value: unknown): value is ErrorResponse {
  return (
    !!value &&
    typeof value === 'object' &&
    'message' in value &&
    typeof value.message === 'string'
  )
}

async function local(
  path: string,
  method: 'GET' | 'POST' | 'DELETE',
  body?: unknown,
  scope?: RequestScope,
): Promise<unknown> {
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: {
      'X-Mesiteia': '1',
      ...(scope?.workspace && { 'X-Mesiteia-Workspace': scope.workspace }),
      ...(scope?.role && { 'X-Mesiteia-Role': scope.role }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
    redirect: 'error',
  })
  const result: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message = isErrorResponse(result) ? result.message : 'Could not complete this request.'
    if (response.status === 401) throw new SessionEnded(message)
    if (response.status === 403) throw new AccessError(message)
    throw new Error(message)
  }
  return result
}

export async function session(change?: DemoWorkspace | null): Promise<DemoSession> {
  if (hosted) throw new AccessError(accessMessage)
  const method = change === undefined ? 'GET' : change === null ? 'DELETE' : 'POST'
  const result = await local('/api/session', method, change ? { workspace: change } : undefined)
  if (result && typeof result === 'object' && 'workspace' in result) {
    const item = demoWorkspaces.find((entry) => entry.id === result.workspace)
    if (item || result.workspace === null) return { workspace: item?.id ?? null }
  }
  throw new AccessError('Unable to verify your demo session.')
}

async function forge(body?: Command): Promise<unknown> {
  try {
    const { invoke } = await import('@forge/bridge')
    return await invoke<Result | ErrorResponse>(
      'api',
      body
        ? { method: 'POST', path: '/api/action', body }
        : { method: 'GET', path: '/api/state' },
    )
  } catch {
    // Bridge diagnostics may contain information unsuitable for display.
    throw new AccessError(accessMessage)
  }
}

function isResult(value: unknown): value is Result {
  if (!value || typeof value !== 'object' || !('state' in value)) return false
  const state = value.state as Result['state'] | undefined
  return (
    !!state &&
    typeof state.role === 'string' &&
    /^(maya|sam|member-\d+)$/.test(state.role) &&
    Object.hasOwn(state.names ?? {}, state.role) &&
    Object.entries(state.names ?? {}).every(
      ([key, value]) =>
        /^(maya|sam|member-\d+)$/.test(key) && typeof value === 'string' && !!value.trim(),
    ) &&
    typeof state.names?.maya === 'string' &&
    typeof state.names.sam === 'string' &&
    typeof state.project === 'string' &&
    typeof state.openai === 'boolean' &&
    typeof state.realtime === 'boolean' &&
    Array.isArray(state.issues) &&
    Array.isArray(state.notes) &&
    Array.isArray(state.standups) &&
    state.issues.every(
      (issue) => typeof issue?.key === 'string' && typeof issue.summary === 'string',
    ) &&
    state.notes.every((note) => typeof note?.text === 'string' && Array.isArray(note.preview)) &&
    state.standups.every(
      (run) =>
        run?.status === 'pending' ||
        run?.status === 'outdated' ||
        (run?.status === 'ready' &&
          typeof run.recap === 'string' &&
          Array.isArray(run.discussion) &&
          Array.isArray(run.plan?.steps) &&
          typeof run.plan.id === 'string' &&
          /^[a-f0-9]{64}$/.test(run.plan.id) &&
          Number.isFinite(Date.parse(run.validUntil))),
    )
  )
}

export async function request(
  scope: RequestScope,
  action?: Action,
  requestId = crypto.randomUUID(),
): Promise<Result> {
  const body = action && { ...action, requestId }
  const result = hosted
    ? await forge(body)
    : await local(body ? '/api/action' : '/api/state', body ? 'POST' : 'GET', body, scope)
  if (isErrorResponse(result)) throw new Error(result.message)
  if (
    !isResult(result) ||
    (hosted ? result.state.mode !== 'LIVE' : !['DEMO', 'TEST'].includes(result.state.mode))
  ) {
    throw new AccessError(
      hosted ? accessMessage : 'Open the local demo or use the Mesiteia app in Jira.',
    )
  }
  if (
    !hosted &&
    !demoWorkspaces.some((w) => w.id === scope.workspace && w.label === result.state.project)
  )
    throw new SessionEnded('Your workspace changed.')
  return result
}

export function describeError(error: unknown) {
  if (error instanceof TypeError || error instanceof DOMException) {
    return 'Connection interrupted. Check the workspace before trying again.'
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

export async function readControls(
  scope: RequestScope,
  id: string,
  after: number,
): Promise<VoiceControl[]> {
  const path = '/api/call-controls'
  const body = { id, after }
  const result = hosted
    ? await (await import('@forge/bridge')).invoke<unknown>('api', { method: 'POST', path, body })
    : await local(path, 'POST', body, scope)
  if (
    !result ||
    typeof result !== 'object' ||
    !('controls' in result) ||
    !Array.isArray(result.controls) ||
    !result.controls.every(isVoiceControl)
  ) {
    throw new Error('Call controls unavailable.')
  }
  return result.controls
}
