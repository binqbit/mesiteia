import { useEffect, useState } from 'react'
import { ArrowRight, ChevronDown, Link2, LoaderCircle, LockKeyhole, RefreshCw } from 'lucide-react'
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

export type JiraEntry =
  { selection: JiraSelection; solo?: boolean; other?: JiraSelection } | 'fixed'
type Open = (entry: JiraEntry) => void

function Handoff({
  pair,
  issues,
  open,
}: {
  pair: JiraPair
  issues: JiraChoice[]
  open: (selection: JiraSelection) => void
}) {
  const { search, adapter, role, ticket, solo } = pair
  const rehearsal = solo ? 'Solo rehearsal · ' + (role === 'maya' ? search.key : adapter.key) : ''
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
          onClick={() => open(shortcut ? { ticket, shortcut } : { ticket })}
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
  const Heading = work.privateAvailable ? 'h2' : 'h1'
  const solo = pairs.some((pair) => pair.solo)
  const team = pairs.some((pair) => !pair.solo)

  // Reuse the second signed choice for this exact pair only. Forge still
  // checks the assignment, viewer and link on every request.
  function choose(pair: JiraPair, selection: JiraSelection) {
    if (!pair.solo) return open({ selection })
    const other = pairs.find(
      (candidate) =>
        candidate.solo &&
        candidate.role !== pair.role &&
        candidate.search.key === pair.search.key &&
        candidate.adapter.key === pair.adapter.key,
    )
    open({ selection, solo: true, other: other && { ticket: other.ticket } })
  }
  return (
    <>
      {pairs.length > 0 ? (
        <>
          <Heading>{focused ? 'Choose a handoff for this task' : 'Choose a Jira handoff'}</Heading>
          {solo ? (
            <p>
              For a solo rehearsal, you play both sides. Start with the task that blocks the other,
              then use <strong>Change Jira work</strong> to switch roles.
            </p>
          ) : (
            <p>Choose the linked tasks you want to discuss with your assistant.</p>
          )}
          {pairs.map((pair) => (
            <Handoff
              key={pair.ticket}
              pair={pair}
              issues={issues}
              open={(entry) => choose(pair, entry)}
            />
          ))}
          <p className="jira-disclosure">
            {team && 'For team handoffs, check that both assignees agree and can read both tasks. '}
            Opening a handoff sends selected task details and assignee identities to Mesiteia. Jira
            stays read-only.
          </p>
        </>
      ) : (
        <>
          <Heading>
            {focused
              ? 'No handoff for this task'
              : work.privateAvailable
                ? 'Jira handoffs'
                : issues.length
                  ? 'No matching handoff yet'
                  : 'No open tasks found'}
          </Heading>
          <p>
            {focused
              ? 'Check that this task is open, assigned to you and linked to work both people can access.'
              : 'To coordinate with another assistant, link two open tasks with “blocks” in the same Jira project.'}
          </p>
          <details open={!work.privateAvailable}>
            <summary>
              Set up a handoff in Jira <ChevronDown />
            </summary>
            <ol className="steps">
              <li>
                Use two open tasks. Assign one to yourself and the other to a teammate, or assign
                both to yourself for a solo rehearsal.
              </li>
              <li>
                From the task that needs to happen first, add a <strong>blocks</strong> link to the
                task waiting on it.
              </li>
              <li>Check that each assignee can read both tasks. Then refresh here.</li>
            </ol>
          </details>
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
        <details open={!pairs.length && !work.privateAvailable}>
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
  const privateAvailable = work && 'privateAvailable' in work && work.privateAvailable === true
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
        {privateAvailable && (
          <section className="private-entry">
            <div>
              <h1>Just you and Mesiteia</h1>
              <p id="private-details">
                Chat or call without linking tasks. Your notes stay separate from team updates.
              </p>
            </div>
            <button
              className="primary"
              aria-describedby="private-details"
              onClick={() => open({ selection: { ticket: 'private' } })}
            >
              <LockKeyhole /> Open private assistant
            </button>
          </section>
        )}
        {work?.mode === 'unavailable' && (
          <>
            {privateAvailable ? (
              <h2>Jira work is unavailable</h2>
            ) : (
              <h1>Jira work is unavailable</h1>
            )}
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
