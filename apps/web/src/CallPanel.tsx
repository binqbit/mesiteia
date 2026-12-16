import { useEffect, useId, useState } from 'react'
import { Clock3, Mic, MicOff, PhoneOff } from 'lucide-react'
import { Orb } from './Orb'
import type { useVoice } from './voice'

type Voice = ReturnType<typeof useVoice>

function RemainingTime({ deadline }: { deadline: number }) {
  const remaining = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
  const [seconds, setSeconds] = useState(remaining)
  useEffect(() => {
    const timer = window.setInterval(() => setSeconds(remaining()), 500)
    return () => window.clearInterval(timer)
  }, [deadline])
  return (
    <span role="timer" className={seconds <= 10 ? 'time-left soon' : 'time-left'}>
      <Clock3 aria-hidden="true" />
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} left
    </span>
  )
}

function activity(voice: Voice) {
  if (voice.state === 'starting') return 'Connecting…'
  if (voice.state === 'speaking') return 'Mesiteia is speaking'
  if (voice.state === 'thinking') return 'Thinking…'
  if (voice.muted) return 'You’re muted'
  if (voice.micUnavailable) return 'Microphone paused'
  return voice.realtime ? 'Your turn' : 'Listening'
}

function guidance(voice: Voice) {
  if (voice.message) return voice.message
  if (voice.state === 'starting') return 'Allow microphone access if your browser asks.'
  if (voice.muted) return 'You can still hear replies. Unmute to speak.'
  if (voice.state === 'speaking')
    return voice.realtime ? 'Speak to interrupt.' : 'Wait for Listening before you speak.'
  if (voice.state === 'thinking') return 'Your assistant is preparing a reply.'
  return voice.realtime
    ? 'Pause after your question so Mesiteia can reply.'
    : 'Say a message in English.'
}

export function CallPanel({ voice }: { voice: Voice }) {
  const stateId = useId()
  const connecting = voice.state === 'starting'
  const listening = voice.realtime || voice.state === 'listening'
  const paused = voice.micUnavailable || !listening
  const micState = connecting
    ? 'Mic off'
    : voice.muted
      ? 'Mic muted'
      : paused
        ? 'Mic paused'
        : 'Mic on'
  const live = !connecting && !voice.muted && !paused
  return (
    <section className="call-session" aria-label="Voice call">
      <div className="call-meta">
        <span>{voice.realtime ? 'OpenAI Realtime' : 'On-device speech'}</span>
        {voice.deadline !== undefined && <RemainingTime deadline={voice.deadline} />}
      </div>
      <Orb active={voice.state === 'speaking'} levels={voice.realtime ? voice.levels : undefined} />
      <div className="call-feedback" role="status" aria-atomic="true">
        <h2>{activity(voice)}</h2>
        <p>{guidance(voice)}</p>
      </div>
      <div className="mic-status" data-live={live} data-muted={voice.muted}>
        {live ? <Mic aria-hidden="true" /> : <MicOff aria-hidden="true" />}
        <span id={stateId}>{micState}</span>
        {voice.realtime && (
          <meter ref={voice.meter} aria-label="Microphone level" min="0" max="100" />
        )}
      </div>
      <div className="call-controls">
        <button
          className={voice.muted ? 'primary resume-mic' : 'secondary'}
          aria-describedby={stateId}
          disabled={connecting}
          onClick={voice.toggleMute}
        >
          {voice.muted ? <Mic aria-hidden="true" /> : <MicOff aria-hidden="true" />}
          {voice.muted ? 'Unmute mic' : 'Mute mic'}
        </button>
        <button className="primary danger" onClick={voice.stop}>
          <PhoneOff aria-hidden="true" /> End call
        </button>
      </div>
    </section>
  )
}
