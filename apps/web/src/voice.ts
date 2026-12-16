import { useEffect, useRef, useState } from 'react'
import type { LanguageState } from '../../../libs/common/language'
import type {
  Activity,
  LiveActions,
  SessionEvents,
  VoiceLevels,
  VoiceSession,
} from './voice/session'
import { availableEngine, DeviceSpeech, type DeviceReply } from './voice/device'
import { RealtimeAudio } from './voice/realtime'

type Status = 'idle' | 'starting' | Activity | 'error'
const silence: VoiceLevels = {
  input: 0,
  output: 0,
  inputBrightness: 0,
  outputBrightness: 0,
}

// Keep the meter sensitive to faint room sounds without animating the orb for them.
function motionLevel(level: number) {
  return Math.max(0, (level - 0.24) / 0.76)
}

type VoiceOptions = Partial<LiveActions> & {
  owner: string
  language?: LanguageState
  chatUsesOpenAI?: boolean
  onTurn(text: string): Promise<DeviceReply>
}

function useDeviceAvailability(enabled: boolean, language?: string) {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let disposed = false
    async function check() {
      const engine = await availableEngine(language)
      if (!disposed) setAvailable(!!engine)
    }
    void check()
    window.addEventListener('focus', check)
    return () => {
      disposed = true
      window.removeEventListener('focus', check)
    }
  }, [enabled, language])
  return enabled && available
}

export function useVoice(options: VoiceOptions) {
  const [state, setState] = useState<Status>('idle')
  const [muted, setMuted] = useState(false)
  const [quiet, setQuiet] = useState(false)
  const [volume, setVolume] = useState<number | undefined>(100)
  const [volumeOpen, showVolume] = useState(false)
  const [micUnavailable, setMicUnavailable] = useState(false)
  const [recognitionLanguage, setRecognitionLanguage] = useState<string>()
  const [deadline, setDeadline] = useState<number>()
  const meter = useRef<HTMLMeterElement>(null)
  const levels = useRef<VoiceLevels>(silence)
  const [message, setMessage] = useState('')
  const localAvailable = useDeviceAvailability(
    !options.open && (state === 'idle' || state === 'error'),
    options.language?.language,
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
    setMuted(false)
    setQuiet(false)
    setVolume(100)
    showVolume(false)
    levels.current = silence
    setMicUnavailable(false)
    setRecognitionLanguage(undefined)
    setDeadline(undefined)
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
        if (events.active()) setState(value)
      },
      levels: (signal) => {
        // Audio ticks should not re-render the entire conversation.
        if (!events.active()) return
        levels.current = {
          ...signal,
          input: motionLevel(signal.input),
          output: motionLevel(signal.output),
        }
        if (meter.current) meter.current.value = Math.round(signal.input * 100)
      },
      volume: (percent) => {
        if (!events.active()) return
        setVolume(percent)
        showVolume(true)
      },
      quiet: (enabled) => {
        if (events.active()) setQuiet(enabled)
      },
      end: () => {
        if (events.active()) stop()
      },
      deadline: (at) => {
        if (events.active()) setDeadline(at)
      },
      micUnavailable: (unavailable: boolean) => {
        if (events.active()) setMicUnavailable(unavailable)
      },
      recognitionLanguage: (language) => {
        if (events.active()) setRecognitionLanguage(language)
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
        ? new RealtimeAudio(events, {
            open: options.open,
            end: options.end,
            controls: options.controls,
          })
        : new DeviceSpeech(
            events,
            (text) => latest.current.onTurn(text),
            options.language?.language,
          )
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
    setMuted(call.muted)
    levels.current = { ...levels.current, input: 0, inputBrightness: 0 }
    if (meter.current) meter.current.value = 0
    call.session.mute(call.muted)
  }

  return {
    state,
    message,
    localAvailable,
    active: state !== 'idle' && state !== 'error',
    muted,
    quiet,
    volume,
    volumeOpen,
    showVolume,
    adjustVolume: (percent: number) =>
      current.current?.session.setVolume?.(percent),
    micUnavailable,
    recognitionLanguage,
    deadline,
    meter,
    levels,
    realtime: current.current?.destination === 'realtime',
    start,
    stop,
    toggleMute,
  }
}
