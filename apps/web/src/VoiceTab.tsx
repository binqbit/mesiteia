import { useState } from 'react'
import { Phone } from 'lucide-react'
import { CallPanel } from './CallPanel'
import { Orb } from './Orb'
import { Privacy } from './Privacy'
import { ThemeToggle } from './Theme'
import { useVoice } from './voice'
import type { LiveActions } from './voice/session'

function Call({ actions }: { actions: LiveActions }) {
  const [stage, setStage] = useState<'ready' | 'waiting' | 'ended' | 'unconfirmed' | 'failed'>(
    'ready',
  )
  const voice = useVoice({
    owner: 'voice-tab',
    onTurn: async () => {
      throw new Error('Chat is only available in Jira.')
    },
    controls: actions.controls,
    async open(sdp) {
      setStage('waiting')
      try {
        return await actions.open(sdp)
      } catch {
        setStage('failed')
        throw new Error('This call link may have expired or the service may be unavailable.')
      }
    },
    async end(id) {
      try {
        await actions.end(id)
        setStage('ended')
      } catch {
        setStage('unconfirmed')
      }
    },
  })
  if (voice.active) return <CallPanel voice={voice} />
  return (
    <div className="welcome">
      <Orb active={false} />
      {stage === 'ready' ? (
        <>
          <h1>Ready to talk?</h1>
          <p>Start your call to use the microphone. Use the Jira tab for chat and notes.</p>
          {voice.message && (
            <p className="warning" role="alert">
              {voice.message}
            </p>
          )}
          <button
            className="primary call ready"
            onClick={voice.start}
            aria-describedby="call-details"
          >
            <Phone /> Start a call
          </button>
          <small className="call-info" id="call-details">
            Audio goes to OpenAI · Private call summary · Workspace pays
            <br />
            Only calls about linked Jira work can share updates with your team for 48 hours.
          </small>
        </>
      ) : (
        <div role="status">
          <h1>
            {stage === 'waiting'
              ? 'Ending call…'
              : stage === 'failed'
                ? 'Call unavailable'
                : 'Call ended'}
          </h1>
          {voice.message && <p>{voice.message}</p>}
          {stage === 'unconfirmed' && (
            <p>Your microphone is off. The service didn’t confirm hangup.</p>
          )}
          {stage !== 'waiting' && <p>Return to Mesiteia in Jira for notes, chat or a new call.</p>}
        </div>
      )}
    </div>
  )
}

export function VoiceTab({ actions }: { actions?: LiveActions }) {
  const [privacy, setPrivacy] = useState(false)
  return (
    <div className="home voice-tab">
      <header className="home-top">
        <div className="brand">
          <img src="./mark.svg" width="37" alt="" /> Mesiteia
        </div>
        <div className="right">
          <button className="plain" onClick={() => setPrivacy(true)}>
            Privacy
          </button>
          <ThemeToggle />
        </div>
      </header>
      <main>
        {actions ? (
          <Call actions={actions} />
        ) : (
          <div className="welcome">
            <h1>Call link unavailable</h1>
            <p>Return to Mesiteia in Jira and choose “Call in a new tab” for a fresh link.</p>
          </div>
        )}
      </main>
      {privacy && <Privacy close={() => setPrivacy(false)} demo={false} />}
    </div>
  )
}
