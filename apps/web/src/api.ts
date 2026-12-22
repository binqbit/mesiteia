import type {
  JiraChoice,
  JiraPair,
  JiraPicker,
  JiraSelection,
} from '../../../libs/common/jira-picker'
import { isVoiceControl, type VoiceControl } from '../../../libs/common/voice'
import {
  demoWorkspaces,
  type DemoWorkspace,
  type DemoSession,
} from '../../../libs/common/workspaces'
import type { Action, Result, Role } from '../../../libs/common/contract'

export class AccessError extends Error {}
export class RefreshRequired extends AccessError {}
export class SessionEnded extends AccessError {}
export const hosted = import.meta.env.VITE_FORGE === 'true'
export type RequestScope = {
  workspace: DemoWorkspace | null
  role?: Role
  selection?: JiraSelection
}

const accessMessage =
  'Could not open this handoff. Check Jira permissions and the Mesiteia connection, then try again.'
function accessFailure(selection?: JiraSelection) {
  return new AccessError(
    selection?.ticket === 'private'
      ? 'Could not open your private assistant. Check the Mesiteia connection and try again.'
      : accessMessage,
  )
}
type Command = Action & { requestId: string }
type ErrorResponse = { message: string }

function isErrorResponse(value: unknown): value is ErrorResponse {
  return (
    !!value && typeof value === 'object' && 'message' in value && typeof value.message === 'string'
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

function isChoice(issue: JiraChoice) {
  return (
    !!issue && [issue.key, issue.summary, issue.status].every((field) => typeof field === 'string')
  )
}

function isPair(pair: JiraPair) {
  return (
    !!pair &&
    isChoice(pair.search) &&
    isChoice(pair.adapter) &&
    (pair.role === 'maya' || pair.role === 'sam') &&
    typeof pair.ticket === 'string' &&
    !!pair.ticket &&
    pair.ticket !== 'private' &&
    (pair.solo === undefined || pair.solo === true)
  )
}

export async function jiraWork(assigned: boolean): Promise<JiraPicker> {
  try {
    const { invoke } = await import('@forge/bridge')
    const work = await invoke<JiraPicker>('jiraWork', assigned ? { scope: 'assigned' } : {})
    if (!work || !('mode' in work)) return { mode: 'unavailable' }
    if (work.mode === 'fixed' || work.mode === 'configured') return work
    if (work.mode === 'unavailable') return work
    if (
      !assigned &&
      work.mode === 'direct' &&
      typeof work.ticket === 'string' &&
      work.ticket !== 'private' &&
      /^[\w-]{1,8192}$/.test(work.ticket)
    )
      return { mode: 'direct', ticket: work.ticket }
    if (
      work.mode === 'select' &&
      typeof work.more === 'boolean' &&
      Array.isArray(work.issues) &&
      work.issues.every(isChoice) &&
      Array.isArray(work.pairs) &&
      work.pairs.every(isPair)
    )
      return work
    return { mode: 'unavailable' }
  } catch {
    return { mode: 'unavailable' }
  }
}

type Operation =
  | { method: 'GET'; path: '/api/state' }
  | { method: 'POST'; path: '/api/action'; body: Command }
  | { method: 'POST'; path: '/api/call-controls'; body: { id: string; after: number } }
  | { method: 'POST'; path: '/api/voice-link'; body: { language?: string } }

// Keep the handoff with each request. In particular, a late end-call action
// must still target the workspace in which the call began.
async function forge(operation: Operation, selection?: JiraSelection): Promise<unknown> {
  let result: unknown
  try {
    const { invoke } = await import('@forge/bridge')
    result = await invoke<unknown>('api', selection ? { ...operation, selection } : operation)
  } catch {
    // Bridge diagnostics may contain information unsuitable for display.
    throw accessFailure(selection)
  }
  if (isErrorResponse(result) && 'refresh' in result && result.refresh === true)
    throw new RefreshRequired(result.message)
  return result
}

export async function openCallTab(
  scope: RequestScope,
  language: string | undefined,
  signal: AbortSignal,
) {
  const result = await forge(
    { method: 'POST', path: '/api/voice-link', body: language ? { language } : {} },
    scope.selection,
  )
  if (
    !result ||
    typeof result !== 'object' ||
    !('voiceLink' in result) ||
    typeof result.voiceLink !== 'string'
  )
    throw new AccessError(accessMessage)
  const url = new URL(result.voiceLink)
  if (
    url.protocol !== 'https:' ||
    result.voiceLink !== url.origin + '/voice/' + url.hash ||
    !/^#[\w-]{43}$/.test(url.hash)
  )
    throw new AccessError(accessMessage)
  const { router } = await import('@forge/bridge')
  if (!signal.aborted) await router.open(result.voiceLink)
}

function isResult(value: unknown, privateOnly: boolean): value is Result {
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
    Array.isArray(state.issues) &&
    Array.isArray(state.notes) &&
    Array.isArray(state.standups) &&
    (privateOnly
      ? state.privateOnly === true &&
        state.role === 'maya' &&
        state.project === 'Private' &&
        state.names.maya === 'You' &&
        Object.keys(state.names).length === 1 &&
        state.issues.length === 0 &&
        state.standups.length === 0 &&
        !state.exchanges?.length &&
        !state.preparation &&
        !state.context?.briefing &&
        !state.context?.personal?.length &&
        !state.notes.some((note) => note?.sharedUntil)
      : !state.privateOnly && typeof state.names.sam === 'string') &&
    typeof state.project === 'string' &&
    typeof state.openai === 'boolean' &&
    typeof state.realtime === 'boolean' &&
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
    ? await forge(
        body
          ? { method: 'POST', path: '/api/action', body }
          : { method: 'GET', path: '/api/state' },
        scope.selection,
      )
    : await local(body ? '/api/action' : '/api/state', body ? 'POST' : 'GET', body, scope)
  if (isErrorResponse(result)) throw new Error(result.message)
  if (
    !isResult(result, hosted && scope.selection?.ticket === 'private') ||
    (hosted ? result.state.mode !== 'LIVE' : !['DEMO', 'TEST'].includes(result.state.mode))
  ) {
    if (hosted) throw accessFailure(scope.selection)
    throw new AccessError('Open the local demo or use the Mesiteia app in Jira.')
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
    ? await forge({ method: 'POST', path, body }, scope.selection)
    : await local(path, 'POST', body, scope)
  return voiceControls(result)
}

export function voiceControls(result: unknown): VoiceControl[] {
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
