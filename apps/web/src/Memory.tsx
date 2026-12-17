import { useState } from 'react'
import {
  CalendarDays,
  ChevronDown,
  LockKeyhole,
  MessagesSquare,
  Sunrise,
  Trash2,
} from 'lucide-react'
import type { PersonalContext, Period } from '../../../libs/common/context'
import { dateLabel, Dialog, type ScreenProps } from './ui'
import './memory.css'

type ChatMemory = PersonalContext['chat'][number]

// Local calendar dates come from the project. A viewer in a different time
// zone should see the same date rather than the previous evening.
function date(day: string) {
  return new Date(day + 'T00:00:00Z').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function range({ start, end }: Period) {
  return start === end ? date(start) : date(start) + ' – ' + date(end)
}

function Summary({ period }: { period: Period }) {
  return period.summary ? (
    <p className="memory-text">{period.summary}</p>
  ) : (
    <p className="muted">Nothing saved for this period.</p>
  )
}

function Previous({ label, period }: { label: string; period: Period }) {
  return (
    <details>
      <summary>
        <span>
          <strong>{label}</strong>
          <small>{range(period)}</small>
        </span>
        {period.closed && <span className="tag">Closed</span>}
        <ChevronDown aria-hidden="true" />
      </summary>
      <Summary period={period} />
    </details>
  )
}

function ChatEntries({
  entries,
  timeZone,
  busy,
  remove,
}: {
  entries: ChatMemory[]
  timeZone: string
  busy: boolean
  remove: (id: string) => Promise<void>
}) {
  const [id, select] = useState<string>()
  const target = entries.find((entry) => entry.id === id)
  return (
    <details className="memory-chat">
      <summary>
        <MessagesSquare aria-hidden="true" />
        Chat memory · {entries.length}
        <ChevronDown aria-hidden="true" />
      </summary>
      {entries.map((entry) => (
        <div key={entry.id} className="memory-entry">
          <div>
            <small>
              <time dateTime={entry.at}>{dateLabel(entry.at, true, timeZone)}</time>
            </small>
            <p className="memory-text">{entry.summary}</p>
          </div>
          <button
            className="icon"
            disabled={busy}
            title="Remove from memory"
            aria-label={'Remove chat memory from ' + dateLabel(entry.at, true, timeZone)}
            onClick={() => select(entry.id)}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      {target && (
        <Dialog close={() => select(undefined)} title="Remove this memory?">
          <blockquote className="delete-target">{target.summary}</blockquote>
          <p>
            This clears the conversation on screen and removes the summary from your daily, weekly
            and monthly memory. Separate notes and call summaries stay in your workspace.
          </p>
          <footer>
            <button className="secondary" disabled={busy} onClick={() => select(undefined)}>
              Keep memory
            </button>
            <button className="primary danger" disabled={busy} onClick={() => remove(target.id)}>
              Remove memory
            </button>
          </footer>
        </Dialog>
      )}
    </details>
  )
}

function AcrossProjects({
  entries,
  timeZone,
  run,
  busy,
}: Pick<ScreenProps, 'run' | 'busy'> & {
  entries: NonNullable<PersonalContext['personal']>
  timeZone: string
}) {
  const [selected, select] = useState<string>()
  const target = entries.find((item) => item.id === selected)
  async function forget(id: string) {
    if (await run({ type: 'forgetPersonal', id }, 'Removed from cross-project memory'))
      select(undefined)
  }
  return (
    <details className="panel memory-long">
      <summary>
        Across my projects · {entries.length}
        <ChevronDown aria-hidden="true" />
      </summary>
      <p className="muted">
        Only you and your assistant can use these preferences and availability on this Jira site.
        Team updates have separate controls in Shared details.
      </p>
      {entries.map(({ id, detail, until }, i) => (
        <div key={id} className="memory-entry">
          <div>
            <small>
              {until ? 'Until ' + dateLabel(until, true, timeZone) : 'Personal preference'}
            </small>
            <p className="memory-text">{detail}</p>
          </div>
          <button
            className="icon"
            disabled={busy}
            title="Remove from cross-project memory"
            aria-label={'Remove personal memory ' + (i + 1)}
            onClick={() => select(id)}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      {target && (
        <Dialog close={() => select(undefined)} title="Stop using this across projects?">
          <blockquote className="delete-target">{target.detail}</blockquote>
          <p>
            Your assistant will forget this across projects. The original note stays in its project.
            You can remove it or withdraw a team update there.
          </p>
          <footer>
            <button className="secondary" disabled={busy} onClick={() => select(undefined)}>
              Keep memory
            </button>
            <button className="primary danger" disabled={busy} onClick={() => forget(target.id)}>
              Remove memory
            </button>
          </footer>
        </Dialog>
      )}
    </details>
  )
}

export function Memory({
  current,
  run,
  busy,
}: Pick<ScreenProps, 'run' | 'busy'> & { current: PersonalContext }) {
  const [past, setPast] = useState<PersonalContext>()
  const context = past ?? current
  const { today, yesterday, week, month, previousMonth, longTerm, chat, briefing } = context
  const [day, setDay] = useState(current.today.start)
  async function review(date: string) {
    if (date === current.today.start) {
      setDay(date)
      setPast(undefined)
      return
    }
    const result = await run({ type: 'context', day: date })
    if (result?.context?.today.start === date) setPast(result.context)
  }
  async function remove(id: string) {
    const result = await run({ type: 'forgetChat', id }, 'Chat memory removed')
    if (!result) return
    if (past) {
      setPast(undefined)
      setDay(current.today.start)
    }
  }

  return (
    <section aria-label="Private memory" className="memory">
      <form
        className="memory-picker"
        onSubmit={(event) => {
          event.preventDefault()
          void review(day)
        }}
      >
        <small className="row">
          <LockKeyhole aria-hidden="true" /> Private · {current.timeZone}
        </small>
        <div className="row">
          <input
            type="date"
            aria-label="Memory date"
            max={current.today.start}
            required
            disabled={busy}
            value={day}
            onChange={(event) => setDay(event.target.value)}
          />
          <button className="secondary" disabled={busy || !day || day === today.start}>
            View
          </button>
          {past && (
            <button
              type="button"
              className="plain accent"
              disabled={busy}
              onClick={() => review(current.today.start)}
            >
              Today
            </button>
          )}
        </div>
      </form>
      <article className="panel memory-day" key={'day/' + today.start}>
        <div className="eyebrow">
          <CalendarDays />
          {range(today)}
        </div>
        <h2>{past ? 'Day in review' : 'Today so far'}</h2>
        <Summary period={today} />
        {!!chat.length && (
          <ChatEntries entries={chat} timeZone={context.timeZone} busy={busy} remove={remove} />
        )}
        {!past && !!briefing?.length && (
          <div className="memory-brief">
            <h3>
              <Sunrise />
              Your standup briefing
            </h3>
            <ul>
              {briefing.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </div>
        )}
      </article>
      {!past && !!current.personal?.length && (
        <AcrossProjects
          entries={current.personal}
          timeZone={current.timeZone}
          busy={busy}
          run={run}
        />
      )}
      <article className="panel memory-periods" key={'past/' + yesterday.start}>
        <h2>Looking back</h2>
        <Previous label={past ? 'Previous day' : 'Yesterday'} period={yesterday} />
        <Previous label={past ? 'Selected week' : 'This week'} period={week} />
        <Previous label={past ? 'Selected month' : 'This month'} period={month} />
        <Previous label="Previous month" period={previousMonth} />
      </article>
      {!!longTerm.length && (
        <details className="panel memory-long">
          <summary>
            Long-term memory <ChevronDown aria-hidden="true" />
          </summary>
          <ul>
            {longTerm.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
