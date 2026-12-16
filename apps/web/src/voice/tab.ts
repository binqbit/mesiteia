import { AccessError, voiceControls } from '../api'
import type { LiveActions } from './session'

function isToken(value: unknown): value is string {
  return typeof value === 'string' && /^[\w-]{43}$/.test(value)
}

const unavailable = 'This call link is unavailable or has expired.'

async function post(
  action: 'start' | 'controls' | 'end',
  token: string,
  body: { sdp: string } | { id: string; after?: number },
): Promise<unknown> {
  if (!token) throw new AccessError(unavailable)
  const response = await fetch('/voice/' + action, {
    method: 'POST',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    keepalive: action === 'end',
    cache: 'no-store',
    signal: AbortSignal.timeout(action === 'start' ? 30000 : 10000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (response.status === 401 || response.status === 403 || response.status === 410)
    throw new AccessError(unavailable)
  if (!response.ok) throw new Error('The call service is unavailable.')
  return response.json().catch(() => null)
}

// The initial grant can only start one call. Keep both grants inside this
// closure, outside React state, and discard each as soon as it is consumed.
export function takeCallLink(): LiveActions | undefined {
  let ticket = location.hash.slice(1)
  history.replaceState(null, '', '/voice/')
  if (window.self !== window.top || !isToken(ticket)) return
  let control = ''
  return {
    async open(sdp) {
      const start = ticket
      ticket = ''
      const result = await post('start', start, { sdp })
      if (
        !result ||
        typeof result !== 'object' ||
        !('token' in result) ||
        !isToken(result.token) ||
        result.token === start ||
        !('call' in result) ||
        !result.call ||
        typeof result.call !== 'object'
      )
        throw new AccessError(unavailable)
      const call = result.call
      if (
        !('id' in call) ||
        typeof call.id !== 'string' ||
        !call.id ||
        !('sdp' in call) ||
        typeof call.sdp !== 'string' ||
        !call.sdp ||
        !('seconds' in call) ||
        typeof call.seconds !== 'number' ||
        !('controls' in call) ||
        call.controls !== true
      )
        throw new AccessError(unavailable)
      control = result.token
      return { id: call.id, sdp: call.sdp, seconds: call.seconds, controls: true }
    },
    async controls(id, after) {
      return voiceControls(await post('controls', control, { id, after }))
    },
    async end(id) {
      const final = control
      control = ''
      const result = await post('end', final, { id })
      if (!result || typeof result !== 'object' || !('ended' in result) || result.ended !== true)
        throw new Error('Could not confirm hangup.')
    },
  }
}
