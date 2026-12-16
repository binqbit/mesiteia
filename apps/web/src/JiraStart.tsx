import { useEffect, useState } from 'react'
import { ArrowRight, ChevronDown, Link2, LoaderCircle, RefreshCw } from 'lucide-react'
import type {
  JiraChoice,
  JiraPair,
  JiraPicker,
  JiraSelection,
} from '../../../libs/common/jira-picker'
import { jiraWork } from './api'
import { Privacy } from './Privacy'
import { ThemeToggle } from './Theme'
import { JiraLink, WorkItem } from './JiraWork'

export type JiraEntry = { selection: JiraSelection; solo?: boolean } | 'fixed'
type Open = (entry: JiraEntry) => void

function Handoff({ pair, issues, open }: { pair: JiraPair; issues: JiraChoice[]; open: Open }) {
  const { search, adapter, role, ticket, solo } = pair
  const rehearsal = solo
    ? 'Solo rehearsal · ' + (role === 'maya' ? 'API owner' : 'Adapter owner')
    : ''
  const [shortcut, select] = useState('')
  const project = adapter.key.split('-')[0]
  const alternatives =
    role === 'sam'
      ? issues.filter(
          ({ key, backupEligible }) =>
            backupEligible === true &&
            key !== search.key &&
            key !== adapter.key &&
            key.split('-')[0] === project,
        )
      : []
  return (
    <article
      className="panel jira-pair"
      aria-label={[rehearsal, search.key + ' blocks ' + adapter.key].filter(Boolean).join(' · ')}
    >
      {rehearsal && <span className="tag">{rehearsal}</span>}
      <JiraLink search={search} adapter={adapter} role={role} />
      <footer>
        {alternatives.length > 0 && (
          <label>
            Backup task (optional)
            <select value={shortcut} onChange={(event) => select(event.target.value)}>
              <option value="">Choose an independent task</option>
              {alternatives.map((issue) => (
                <option key={issue.key} value={issue.key}>
                  {issue.key} · {issue.summary}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          className="primary"
          onClick={() => open({ selection: shortcut ? { ticket, shortcut } : { ticket }, solo })}
        >
          Open assistant <ArrowRight />
        </button>
      </footer>
    </article>
  )
}

type Choices = Extract<JiraPicker, { mode: 'select' }>
function ChooseWork({ work, open }: { work: Choices; open: Open }) {
  const { issues, pairs, more, focused } = work
  return (
    <>
      {pairs.length > 0 ? (
        <>
          <h1>{focused ? 'Choose a handoff for this task' : 'Choose a Jira handoff'}</h1>
          <p>Pick the API and adapter you want your agents to coordinate.</p>
          {pairs.some((pair) => pair.solo) && (
            <p className="jira-disclosure">
              In a solo rehearsal, both tasks are yours. Open the API role first, then use
              <strong> Change Jira work </strong>to see the adapter plan under your own account.
            </p>
          )}
          {pairs.map((pair) => (
            <Handoff key={pair.ticket} pair={pair} issues={issues} open={open} />
          ))}
          <p className="jira-disclosure">
            {pairs.some((pair) => !pair.solo) &&
              'For team handoffs, check that both assignees agree and can read both tasks. '}
            Opening a handoff sends selected task details and assignee identities to Mesiteia. Jira
            stays read-only.
          </p>
        </>
      ) : (
        <>
          <h1>
            {focused
              ? 'No handoff for this task'
              : issues.length
                ? 'No matching handoff yet'
                : 'No open tasks found'}
          </h1>
          <p>
            {focused
              ? 'Check that this task is open, assigned to you and linked to work both people can access.'
              : 'Mesiteia looks for an API task that blocks an adapter in the same Jira project.'}
          </p>
          <section className="panel">
            <h2>Set up a handoff in Jira</h2>
            <ol className="steps">
              <li>
                Use two open tasks. Assign one to yourself and the other to a teammate, or assign
                both to yourself for a solo rehearsal.
              </li>
              <li>
                From the API task, add a <strong>blocks</strong> link to the adapter.
              </li>
              <li>Check that each assignee can read both tasks. Then refresh here.</li>
            </ol>
          </section>
        </>
      )}
      {more && (
        <p className="jira-disclosure">
          {focused
            ? 'This task has more links than we could check. Choose a visible pair or open the other task in Jira.'
            : 'Results are limited to your 20 most recently updated open tasks and 20 blocking links. If work is missing, check its assignment, access and latest update in Jira.'}
        </p>
      )}
      {issues.length > 0 && (
        <details open={!pairs.length}>
          <summary>
            Open tasks assigned to you ({issues.length}) <ChevronDown />
          </summary>
          {issues.map((issue) => (
            <WorkItem key={issue.key} issue={issue} />
          ))}
        </details>
      )}
    </>
  )
}

export function JiraStart({ open, showAssigned }: { open: Open; showAssigned: boolean }) {
  const [assigned, showRecent] = useState(showAssigned)
  const [work, setWork] = useState<JiraPicker>()
  const [privacy, setPrivacy] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    // A stale response must not restore work after the tab loses visibility.
    let sequence = 0
    async function refresh() {
      const current = ++sequence
      setWork(undefined)
      if (document.hidden) return
      const result: JiraPicker = navigator.onLine
        ? await jiraWork(assigned)
        : { mode: 'unavailable' }
      if (current !== sequence) return
      if (result.mode === 'direct') open({ selection: { ticket: result.ticket } })
      else if (result.mode === 'fixed') open('fixed')
      else setWork(result)
    }
    void refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    window.addEventListener('offline', refresh)
    return () => {
      sequence++
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', refresh)
    }
  }, [attempt, open, assigned])
  return (
    <div className="home jira-entry">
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
        </div>
      </header>
      <main>
        <div className="row between">
          <span className="eyebrow">
            <Link2 /> Jira Cloud · Read-only
          </span>
          {work && (
            <button className="plain" onClick={() => retry(attempt + 1)}>
              <RefreshCw /> {work.mode === 'unavailable' ? 'Try again' : 'Refresh'}
            </button>
          )}
        </div>
        {!work && (
          <p className="row" role="status">
            <LoaderCircle className="spin" /> Checking your Jira work…
          </p>
        )}
        {work?.mode === 'unavailable' && (
          <>
            <h1>Jira work is unavailable</h1>
            <p role="alert">
              Check your connection and Jira project access, then try again. If this continues, ask
              your site administrator to check the Mesiteia installation and permissions.
            </p>
          </>
        )}
        {work?.mode === 'configured' && (
          <>
            <h1>This site uses a configured handoff</h1>
            <p>Your team’s linked work can differ from the issue you opened.</p>
            <button className="primary" onClick={() => open('fixed')}>
              Open configured handoff
            </button>
          </>
        )}
        {work?.mode === 'select' && <ChooseWork work={work} open={open} />}
        {work && 'focused' in work && work.focused && !assigned && (
          <button className="secondary" onClick={() => showRecent(true)}>
            Show my recent work
          </button>
        )}
      </main>
      {privacy && <Privacy demo={false} close={() => setPrivacy(false)} />}
    </div>
  )
}
