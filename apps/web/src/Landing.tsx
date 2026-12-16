import { useState } from 'react'
import {
  ArrowRight,
  AudioLines,
  ChevronDown,
  Layers,
  LockKeyhole,
  UsersRound,
  Route,
} from 'lucide-react'
import { demoWorkspaces, type DemoWorkspace } from '../../../libs/common/workspaces'
import { Orb } from './Orb'
import { Privacy } from './Privacy'
import { ThemeToggle } from './Theme'

function StandupExample() {
  return (
    <figure className="example" aria-label="Example of a private note and its shared update">
      <svg className="ripples" viewBox="-270 -245 540 490" fill="none" aria-hidden="true">
        {Array.from({ length: 17 }, (_, i) => (
          <ellipse
            key={i}
            rx={132 + i * 8.2}
            ry={119 + i * 5.6}
            transform={'rotate(' + (-48 + i * 2) + ')'}
            stroke="currentColor"
            strokeWidth=".8"
            opacity={0.42 - i * 0.018}
          />
        ))}
      </svg>
      <Orb active={false} />
      <div className="snippet private-note">
        <strong>
          <LockKeyhole />
          Private note
        </strong>
        “I’m off Friday to go snowboarding.”
      </div>
      <div className="snippet shared-note">
        <strong>
          <UsersRound />
          Shared at standup
        </strong>
        Unavailable on Friday.
      </div>
    </figure>
  )
}

export function Landing({
  enter,
  error,
}: {
  enter: (workspace: DemoWorkspace) => Promise<void>
  error: string
}) {
  const [selected, select] = useState<DemoWorkspace>('alder')
  const [privacy, setPrivacy] = useState(false)
  const login = () => void enter(selected)
  return (
    <div className="home">
      <header className="home-top">
        <div className="brand">
          <img src="./mark.svg" width="37" alt="" />
          Mesiteia
        </div>
        <div className="right">
          <button className="plain" onClick={() => setPrivacy(true)}>
            Privacy
          </button>
          <ThemeToggle />
          <button className="secondary" onClick={login}>
            Log in <ArrowRight />
          </button>
        </div>
      </header>
      <main className="intro">
        <div className="pitch">
          <h1>
            Talk to your agent.
            <br />
            <span>Skip the standup.</span>
          </h1>
          <p>
            Stuck on something? Talk it through with your agent. It helps your team find a way
            forward by sharing work updates while keeping personal reasons private.
          </p>
          <div className="entry">
            <label>
              <Layers />
              <select
                aria-label="Demo workspace"
                value={selected}
                onChange={(event) => select(event.target.value as DemoWorkspace)}
              >
                {demoWorkspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                  </option>
                ))}
              </select>
              <ChevronDown />
            </label>
            <button className="primary" onClick={login}>
              Try the demo <ArrowRight />
            </button>
          </div>
          <small>Guest access · No Jira account needed</small>
          <small className="policy-link">
            By using the demo, you agree to the{' '}
            <button onClick={() => setPrivacy(true)}>privacy policy</button>. Use fictional data.
          </small>
          {error && (
            <p role="alert" className="warning">
              {error}
            </p>
          )}
        </div>
        <StandupExample />
      </main>
      <section className="process" aria-label="How it works">
        <div>
          <AudioLines />
          <h2>Talk or type</h2>
          <p>Tell your agent what changed or ask about your next task.</p>
        </div>
        <div>
          <LockKeyhole />
          <h2>Review what’s shared</h2>
          <p>
            Clear work updates can be shared automatically. Review or withdraw them in My notes.
          </p>
        </div>
        <div>
          <Route />
          <h2>Get your plan</h2>
          <p>Your agents compare dependencies and suggest what can start today.</p>
        </div>
      </section>
      {privacy && <Privacy demo close={() => setPrivacy(false)} />}
    </div>
  )
}
