import { useEffect, useId, useRef, useState } from 'react'
import { Clock3, Mic, MicOff, PhoneOff, Volume1, Volume2, VolumeX } from 'lucide-react'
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
  if (voice.quiet) return 'Quiet mode'
  if (voice.volume === 0) return 'Replies muted'
  if (voice.state === 'speaking') return 'Mesiteia is speaking'
  if (voice.state === 'thinking') return 'Thinking…'
  if (voice.muted) return 'You’re muted'
  if (voice.micUnavailable) return 'Microphone paused'
  return voice.realtime ? 'Your turn' : 'Listening'
}

function guidance(voice: Voice) {
  if (voice.message) return voice.message
  if (voice.state === 'starting') return 'Allow microphone access if your browser asks.'
  if (voice.quiet)
    return voice.muted
      ? 'Unmute to ask Mesiteia to continue.'
      : 'Listening quietly. Say “continue” when you’re ready.'
  if (voice.volume === 0) return 'Raise the reply volume to hear Mesiteia.'
  if (voice.muted) return 'You can still hear replies. Unmute to speak.'
  if (voice.state === 'speaking')
    return voice.realtime ? 'Speak to interrupt.' : 'Wait for Listening before you speak.'
  if (voice.state === 'thinking') return 'Your assistant is preparing a reply.'
  return 'Pause after your question so Mesiteia can reply.'
}

function ReplyVolume({ voice }: { voice: Voice }) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const { volume, volumeOpen, showVolume } = voice
  const Icon = volume === 0 ? VolumeX : (volume ?? 100) < 50 ? Volume1 : Volume2
  return (
    <div
      className="reply-volume"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && volumeOpen) {
          showVolume(false)
          trigger.current?.focus()
        }
      }}
    >
      <button
        type="button"
        className="icon"
        ref={trigger}
        aria-label="Reply volume"
        title={volumeOpen ? 'Close volume control' : 'Reply volume'}
        aria-expanded={volumeOpen}
        aria-controls={id}
        disabled={voice.state === 'starting'}
        onClick={() => showVolume(!volumeOpen)}
      >
        <Icon aria-hidden="true" />
      </button>
      {!volumeOpen && <span>OpenAI Realtime</span>}
      <div id={id} className="volume-range" hidden={!volumeOpen}>
        {volume === undefined ? (
          <span role="status">Use device volume</span>
        ) : (
          <>
            <input
              aria-label="Reply volume"
              type="range"
              min="0"
              max="100"
              aria-valuetext={volume + '%'}
              value={volume}
              onChange={(event) => voice.adjustVolume(event.target.valueAsNumber)}
            />
            <output aria-label="Reply volume">{volume}%</output>
          </>
        )}
      </div>
    </div>
  )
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
        {voice.realtime ? (
          <ReplyVolume voice={voice} />
        ) : (
          <span aria-live="polite">
            On-device recognition{voice.recognitionLanguage && ' · ' + voice.recognitionLanguage}
          </span>
        )}
        {voice.deadline !== undefined && <RemainingTime deadline={voice.deadline} />}
      </div>
      <Orb active={voice.state === 'speaking'} levels={voice.realtime ? voice.levels : undefined} />
      <div className="call-feedback" role="status" aria-atomic="true">
        <h1>{activity(voice)}</h1>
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
