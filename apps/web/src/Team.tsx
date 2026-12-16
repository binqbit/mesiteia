import { useState } from 'react'
import {
  ArrowRight,
  ArrowLeftRight,
  CalendarClock,
  Check,
  ChevronDown,
  ClipboardList,
  ExternalLink,
  Link2,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
  UsersRound,
} from 'lucide-react'
import { Avatar, dateLabel, firstName, partner, type ScreenProps } from './ui'
import type { Action, Issue, State } from '../../../libs/common/contract'
import './coordination.css'

function WorkItem({ issue }: { issue: Issue }) {
  const { key, summary, status, url } = issue
  return (
    <div className="issue">
      <span className="task-key">
        {url?.startsWith('https://') ? (
          <a href={url} target="_blank" rel="noreferrer">
            {key}
            <ExternalLink />
          </a>
        ) : (
          key
        )}
      </span>
      <strong>{summary}</strong>
      <span className="tag">{status}</span>
    </div>
  )
}

const checks: Record<State['check'], string> = {
  pending: 'Test pending',
  'wrong-build': 'Build 183 passed',
  passed: 'Build 184 passed',
}

const checkResults: Record<State['check'], string> = {
  pending: 'Build 184 still needs verification.',
  'wrong-build': 'Wrong target. Testing build 183 leaves build 184 unverified.',
  passed: 'The target build passed in the simulation. A person still needs to review it.',
}

export function Jira({
  state,
  busy,
  run,
  go,
  refresh,
}: ScreenProps & { refresh: () => Promise<void> }) {
  const [loading, setLoading] = useState(false)
  const local = state.mode !== 'LIVE'
  return (
    <div className="scroll">
      <section className="content">
        <header className="page-head">
          <div>
            <h1>Jira work</h1>
            <p>
              {local
                ? 'Example tasks for this demo.'
                : 'Current tasks from your connected Jira project.'}{' '}
              Read-only.
            </p>
          </div>
          <button
            className="secondary"
            disabled={loading || busy}
            onClick={async () => {
              setLoading(true)
              try {
                await refresh()
              } finally {
                setLoading(false)
              }
            }}
          >
            <RefreshCw className={loading ? 'spin' : ''} />
            Refresh
          </button>
        </header>
        <div className="panel">
          <div className="eyebrow">
            <Link2 />
            {state.project} · {local ? 'Simulated Jira' : 'Jira Cloud'}
          </div>
          {state.issues.length ? (
            state.issues.map((issue) => <WorkItem key={issue.key} issue={issue} />)
          ) : (
            <p>Work unavailable. Check project access and Mesiteia settings.</p>
          )}
        </div>
        {local && (
          <div className="panel">
            <h2>Contract check</h2>
            <p>
              The adapter targets v2 on staging build 184. Changing the simulated result makes
              current plans out of date.
            </p>
            <div className="segmented sim" role="group" aria-label="Simulated staging result">
              {(Object.keys(checks) as State['check'][]).map((check) => (
                <button
                  key={check}
                  disabled={busy}
                  aria-pressed={state.check === check}
                  onClick={() => {
                    if (state.check !== check) void run({ type: 'check', check })
                  }}
                >
                  {state.check === check && <Check aria-hidden="true" />}
                  {checks[check]}
                </button>
              ))}
            </div>
            <small className={state.check === 'wrong-build' ? 'warning' : ''} role="status">
              {checkResults[state.check]}
            </small>
            <footer>
              <button className="secondary" disabled={busy} onClick={() => go('standup')}>
                Open standup <ArrowRight />
              </button>
            </footer>
          </div>
        )}
      </section>
    </div>
  )
}

function scheduleStatus(state: State, person: string) {
  if (!state.issues.length) {
    return state.scheduled
      ? 'You opted in. Check Jira access or turn off your preference.'
      : 'Off. Restore Jira access to opt in.'
  }
  if (state.scheduled) {
    return state.partnerScheduled
      ? 'Scheduled. Both of you opted in.'
      : 'You opted in. Waiting for ' + person + ' to join.'
  }
  return state.partnerScheduled
    ? person + ' has opted in. Turn this on to start daily standups.'
    : 'Off. Both people need to opt in.'
}

export function Standups({
  state,
  go,
  busy,
  run,
  switchRole,
  refresh,
}: ScreenProps & { switchRole?: () => Promise<void>; refresh: () => Promise<void> }) {
  const [checking, setChecking] = useState(false)
  const [selectedId, setSelectedId] = useState('')
  const person = firstName(state.names[partner(state.role)])
  const workLabel =
    state.mode === 'LIVE'
      ? 'Jira'
      : state.check === 'wrong-build'
        ? 'Wrong build (183)'
        : checks[state.check]
  const selected = state.standups.find((s) => s.id === selectedId) || state.standups[0]
  const plan = selected?.plan
  async function review(id: string) {
    setChecking(true)
    setSelectedId(id)
    try {
      await refresh()
    } finally {
      setChecking(false)
    }
  }
  async function decide(decision: Extract<Action, { type: 'decision' }>['decision']) {
    if (!plan || plan.decision !== 'proposed') return
    const result = await run(
      { type: 'decision', id: selected.id, planId: plan.id, decision },
      decision === 'accepted' ? 'Personal plan accepted' : 'Plan declined',
    )
    if (!result) await review(selected.id)
  }
  const pending = state.standups[0]?.status === 'pending'

  return (
    <div className="scroll">
      <section className="content">
        <header className="page-head">
          <div>
            <h1>Agent standup</h1>
            <p>Your agents compare the updates you and {person} approved.</p>
          </div>
          <button
            className="primary"
            disabled={pending || checking || busy || !state.issues.length}
            onClick={async () => {
              if (await run({ type: 'standup' })) setSelectedId('')
            }}
          >
            {pending ? (
              <>
                <LoaderCircle className="spin" />
                Running…
              </>
            ) : (
              <>
                <UsersRound />
                Run standup
              </>
            )}
          </button>
        </header>
        <div className="row between team-strip">
          <button className="plain" onClick={() => go('jira')}>
            <Link2 />
            {state.project} · {workLabel}
            <ArrowRight />
          </button>
          {switchRole && (
            <button className="plain accent" disabled={busy} onClick={switchRole}>
              <ArrowLeftRight />
              Switch to {person}
            </button>
          )}
        </div>
        {!state.issues.length ? (
          <div className="panel">The linked work is unavailable. Check Jira access.</div>
        ) : !selected ? (
          <div className="panel introduction">
            <div className="people">
              {(['maya', 'sam'] as const).map((role) => (
                <Avatar key={role} name={state.names[role]} role={role} />
              ))}
            </div>
            <h2>Can the adapter start today?</h2>
            <p>
              The agents check whether the response format and cursor are stable enough for sample
              tests. You each get a personal plan. Jira stays unchanged.
            </p>
            <button className="secondary" onClick={() => go('notes')}>
              Review my notes <ArrowRight />
            </button>
          </div>
        ) : (
          <>
            <div className="row between selection">
              {state.standups.length > 1 ? (
                <select
                  aria-label="Standup history"
                  disabled={checking || busy}
                  value={selected.id}
                  onChange={(e) => void review(e.target.value)}
                >
                  {state.standups.map((s, i) => (
                    <option key={s.id} value={s.id}>
                      {i === 0 ? 'Latest · ' : ''}
                      {dateLabel(s.createdAt)} · {s.status}
                    </option>
                  ))}
                </select>
              ) : (
                <small className="muted">{dateLabel(selected.createdAt, true)}</small>
              )}
            </div>
            {checking ? (
              <div className="loader" role="status">
                <LoaderCircle className="spin" />
                Checking access…
              </div>
            ) : selected.status === 'pending' ? (
              <div className="panel row" role="status">
                <LoaderCircle className="spin" />
                Checking the dependency. You can leave this page while the agents work.
              </div>
            ) : selected.status === 'outdated' ? (
              <div className="panel">
                <h2>This plan needs a fresh check</h2>
                <p>Review shared details and run standup again.</p>
              </div>
            ) : (
              <>
                {plan && (
                  <article className="panel plan">
                    <div className="row between">
                      <div className="eyebrow">
                        <LockKeyhole />
                        {firstName(state.names[state.role])}’s personal plan
                      </div>
                      <span className={'tag ' + (plan.decision === 'accepted' ? 'green' : '')}>
                        {plan.decision}
                      </span>
                    </div>
                    <h2>{plan.title}</h2>
                    <ul>
                      {plan.steps.map((step, index) => (
                        <li key={index}>{step}</li>
                      ))}
                    </ul>
                    {plan.decision === 'proposed' && (
                      <>
                        <small>This choice applies only to your plan. Jira stays unchanged.</small>
                        <footer>
                          <button
                            className="plain"
                            disabled={busy}
                            onClick={() => void decide('declined')}
                          >
                            Decline
                          </button>
                          <button
                            className="primary"
                            disabled={busy}
                            onClick={() => void decide('accepted')}
                          >
                            <Check />
                            Accept plan
                          </button>
                        </footer>
                      </>
                    )}
                  </article>
                )}
                <article className="panel">
                  <div className="eyebrow">
                    <UsersRound />
                    Shared recap
                  </div>
                  <p>{selected.recap || 'There is no shared update yet.'}</p>
                  {!!selected.discussion?.length && (
                    <details>
                      <summary>
                        <ClipboardList />
                        Detailed report <ChevronDown />
                      </summary>
                      {selected.discussion.map(({ role, text }, index) => (
                        <div className="exchange" key={index}>
                          <Avatar role={role} name={state.names[role]} />
                          <div>
                            <strong>{state.names[role]}’s agent</strong>
                            <p>{text}</p>
                          </div>
                        </div>
                      ))}
                    </details>
                  )}
                </article>
              </>
            )}
          </>
        )}
        <div className="panel row schedule">
          <CalendarClock />
          <div>
            <strong>Daily standup at 09:00 UTC</strong>
            <small id="schedule-status" role="status">
              {scheduleStatus(state, person)} Current sharing limits apply.
            </small>
          </div>
          <button
            className="daily-switch"
            aria-label="Daily standup"
            aria-describedby="schedule-status"
            role="switch"
            aria-checked={state.scheduled}
            disabled={busy || (!state.issues.length && !state.scheduled)}
            onClick={() => run({ type: 'schedule', enabled: !state.scheduled })}
          >
            <span className="toggle" aria-hidden="true">
              <span />
            </span>
          </button>
        </div>
      </section>
    </div>
  )
}
