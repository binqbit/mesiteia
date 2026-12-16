import type { Action, Result } from '../../../libs/common/contract'

export class AccessError extends Error {}

const accessMessage = 'Check Jira project access and Mesiteia settings, then try again.'
type Command = Action & { requestId: string }
type ErrorResponse = { message: string }

function isErrorResponse(value: unknown): value is ErrorResponse {
  return (
    !!value && typeof value === 'object' && 'message' in value && typeof value.message === 'string'
  )
}

async function local(body?: Command): Promise<unknown> {
  const response = await fetch(body ? '/api/action' : '/api/state', {
    method: body ? 'POST' : 'GET',
    credentials: 'same-origin',
    headers: { 'X-Mesiteia': '1', ...(body && { 'Content-Type': 'application/json' }) },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
    redirect: 'error',
  })
  const result: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message = isErrorResponse(result) ? result.message : 'Could not complete this request.'
    if (response.status === 401 || response.status === 403) throw new AccessError(message)
    throw new Error(message)
  }
  return result
}

async function forge(body?: Command): Promise<unknown> {
  try {
    const { invoke } = await import('@forge/bridge')
    return await invoke<Result | ErrorResponse>(
      'api',
      body ? { method: 'POST', path: '/api/action', body } : { method: 'GET', path: '/api/state' },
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
    (state.role === 'maya' || state.role === 'sam') &&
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

export async function request(action?: Action, requestId = crypto.randomUUID()): Promise<Result> {
  const hosted = import.meta.env.VITE_FORGE === 'true'
  const body = action && { ...action, requestId }
  const result = hosted ? await forge(body) : await local(body)
  if (isErrorResponse(result)) throw new Error(result.message)
  if (
    !isResult(result) ||
    (hosted ? result.state.mode !== 'LIVE' : !['DEMO', 'TEST'].includes(result.state.mode))
  ) {
    throw new AccessError(
      hosted ? accessMessage : 'Open the local demo or use the Mesiteia app in Jira.',
    )
  }
  return result
}

export function describeError(error: unknown) {
  if (error instanceof TypeError || error instanceof DOMException) {
    return 'Connection interrupted. Check the workspace before trying again.'
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}
