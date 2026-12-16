import { useEffect, useRef, useState } from 'react'
import type {
  Activity,
  LiveActions,
  SessionEvents,
  VoiceSession,
} from './voice/session'
import { availableEngine, DeviceSpeech } from './voice/device'
import { RealtimeAudio } from './voice/realtime'

type Status = 'idle' | 'starting' | Activity | 'muted' | 'error'
type VoiceOptions = Partial<LiveActions> & {
  owner: string
  chatUsesOpenAI?: boolean
  onTurn(text: string): Promise<string>
}

function useDeviceAvailability(enabled: boolean) {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let disposed = false
    async function check() {
      const engine = await availableEngine()
      if (!disposed) setAvailable(!!engine)
    }
    void check()
    window.addEventListener('focus', check)
    return () => {
      disposed = true
      window.removeEventListener('focus', check)
    }
  }, [enabled])
  return enabled && available
}

export function useVoice(options: VoiceOptions) {
  const [state, setState] = useState<Status>('idle')
  const [message, setMessage] = useState('')
  const localAvailable = useDeviceAvailability(
    !options.open && (state === 'idle' || state === 'error'),
  )
  const current = useRef<{
    session: VoiceSession
    muted: boolean
    destination: 'realtime' | 'openai-chat' | 'local-chat'
  }>()
  const latest = useRef(options)
  latest.current = options
  const chatDestination = options.chatUsesOpenAI ? 'openai-chat' : 'local-chat'

  function stop() {
    const call = current.current
    current.current = undefined
    call?.session.stop()
    setState('idle')
    setMessage('')
  }

  // Cancel even when the microphone prompt or the server handshake is pending.
  useEffect(() => {
    window.addEventListener('pagehide', stop)
    return () => {
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [options.owner])

  // A Realtime reservation can lower the balance below the cost of another
  // call. It does not change the destination of the call already in progress.
  useEffect(() => {
    const destination = current.current?.destination
    if (
      destination &&
      destination !== 'realtime' &&
      destination !== chatDestination
    ) {
      stop()
      setMessage(
        'Chat processing changed. Start a new call to review the updated settings.',
      )
    }
  }, [chatDestination])

  async function start() {
    if (current.current) return
    if (!!options.open !== !!options.end) {
      setState('error')
      setMessage('Live calls are unavailable. You can continue in Chat.')
      return
    }
    const events: SessionEvents = {
      active: () =>
        current.current?.session === session &&
        latest.current.owner === options.owner &&
        (current.current.destination === 'realtime' ||
          !!latest.current.chatUsesOpenAI === !!options.chatUsesOpenAI),
      muted: () => current.current?.muted ?? true,
      activity: (value) => {
        if (events.active() && !events.muted()) setState(value)
      },
      notice: (value) => {
        if (events.active()) setMessage(value)
      },
      fail: (reason) => {
        if (!events.active()) return
        stop()
        setState('error')
        setMessage(reason)
      },
    }
    const session =
      options.open && options.end
        ? new RealtimeAudio(events, { open: options.open, end: options.end })
        : new DeviceSpeech(events, (text) => latest.current.onTurn(text))
    current.current = {
      session,
      muted: false,
      destination: options.open ? 'realtime' : chatDestination,
    }
    setState('starting')
    setMessage('')
    await session.start()
  }

  function toggleMute() {
    const call = current.current
    if (!call || state === 'starting') return
    call.muted = !call.muted
    setState(call.muted ? 'muted' : 'listening')
    call.session.mute(call.muted)
  }

  return {
    state,
    message,
    localAvailable,
    active: state !== 'idle' && state !== 'error',
    muted: state === 'muted',
    start,
    stop,
    toggleMute,
  }
}
