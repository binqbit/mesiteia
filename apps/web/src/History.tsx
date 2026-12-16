import { useRef, useState } from 'react'
import {
  ArrowUpRight,
  ChevronDown,
  History as HistoryIcon,
  LockKeyhole,
  RefreshCw,
} from 'lucide-react'
import type { ConversationPreview } from '../../../libs/common/archive'
import type { VoiceTask } from '../../../libs/common/tasks'
import { dateLabel, Dialog, firstName, type ScreenProps } from './ui'
import './history.css'

type Actions = Pick<ScreenProps, 'run' | 'busy'>
type HistoryProps = Actions & Pick<ScreenProps, 'state'> & { refresh: () => Promise<void> }

const taskLabels = {
  accepted: 'Accepted',
  planning: 'Planning',
  running: 'In progress',
  waiting: 'Needs your input',
  completed: 'Completed',
  cancelled: 'Cancelled',
  failed: 'Failed',
  unknown: 'Outcome unconfirmed',
}
const callLabels = { ready: 'Summary ready', summarizing: 'Summarizing', failed: 'No summary' }
const working = (task: VoiceTask) => ['accepted', 'planning', 'running'].includes(task.status)

function Sources({ sources }: Pick<VoiceTask, 'sources'>) {
  if (!sources?.length) return null
  return (
    <div className="activity-sources">
      {sources.map(({ url, title }, index) => {
        let target: URL
        try {
          target = new URL(url)
        } catch {
          return null
        }
        if (!['https:', 'http:'].includes(target.protocol) || target.username || target.password)
          return null
        return (
          <a key={index} href={target.href} target="_blank" rel="noopener noreferrer">
            <span>
              {title}
              <small>{target.hostname}</small>
            </span>
            <ArrowUpRight aria-hidden="true" />
          </a>
        )
      })}
    </div>
  )
}

function TaskActions({ task, run, busy }: Actions & { task: VoiceTask }) {
  const [intent, confirm] = useState<'cancelTask' | 'forgetTask'>()
  const canCancel = working(task) || task.status === 'waiting'
  if (!intent)
    return (
      <div className="activity-actions">
        {canCancel && (
          <button className="plain" disabled={busy} onClick={() => confirm('cancelTask')}>
            Cancel task
          </button>
        )}
        <button className="plain" disabled={busy} onClick={() => confirm('forgetTask')}>
          Delete task
        </button>
      </div>
    )

  return (
    <div className="activity-confirm">
      <p>
        {intent === 'cancelTask'
          ? 'Stop this task and keep its entry here?'
          : 'Permanently remove this task and its results?'}
        {working(task) && ' A request already sent may still incur a charge.'}
      </p>
      <div className="activity-actions">
        <button className="secondary" disabled={busy} onClick={() => confirm(undefined)}>
          Keep task
        </button>
        <button
          className="primary danger"
          disabled={busy}
          onClick={() => run({ type: intent, id: task.id, version: task.version })}
        >
          {intent === 'cancelTask' ? 'Cancel task' : 'Delete task'}
        </button>
      </div>
    </div>
  )
}

function TaskRow({ task, ...actions }: Actions & { task: VoiceTask }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <details className="activity-entry" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary>
        <span>
          <strong>{task.brief}</strong>
          <small>
            {taskLabels[task.status]} · {dateLabel(task.updatedAt)}
          </small>
        </span>
        <ChevronDown aria-hidden="true" />
      </summary>
      {expanded && (
        <div className="activity-content">
          {task.query && <small>Public search · {task.query}</small>}
          {working(task) && task.progress && <p>{task.progress}</p>}
          {task.result && <p>{task.result}</p>}
          {task.error && <p>{task.error}</p>}
          {task.status === 'waiting' && (
            <small>Give your assistant the missing details on your next call.</small>
          )}
          <Sources sources={task.sources} />
          {/* A response or revision invalidates any open confirmation. */}
          <TaskActions key={task.version + '/' + task.status} task={task} {...actions} />
        </div>
      )}
    </details>
  )
}

function SummaryRow({
  entry,
  run,
  busy,
  remove,
}: Actions & {
  entry: ConversationPreview
  remove: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [deleting, confirm] = useState(false)
  const [summary, setSummary] = useState('')
  const id = entry.id
  async function toggle() {
    confirm(false)
    setExpanded(!expanded)
    setSummary('')
    if (expanded || entry.status !== 'ready') return
    const result = await run({ type: 'readConversation', id })
    if (result?.conversation?.id === id && result.conversation.summary)
      setSummary(result.conversation.summary)
    else setExpanded(false)
  }
  return (
    <section className="activity-entry">
      <button className="summary-toggle" aria-expanded={expanded} disabled={busy} onClick={toggle}>
        <span>
          <strong>{entry.title}</strong>
          <small>
            {callLabels[entry.status]} · {dateLabel(entry.updatedAt)}
          </small>
        </span>
        <ChevronDown aria-hidden="true" />
      </button>
      {expanded && (
        <div className="activity-content">
          <p>
            {entry.status === 'failed'
              ? 'Mesiteia could not save a summary. No recording is available.'
              : entry.status === 'summarizing'
                ? 'Your summary is being prepared.'
                : summary || 'Loading summary…'}
          </p>
          {deleting && <p>Permanently delete this summary? Saved notes and tasks will stay.</p>}
          <div className="activity-actions">
            {deleting && (
              <button className="secondary" disabled={busy} onClick={() => confirm(false)}>
                Keep
              </button>
            )}
            <button
              className={deleting ? 'primary danger' : 'plain'}
              disabled={busy}
              onClick={async () => {
                if (!deleting) return confirm(true)
                if (await run({ type: 'deleteConversation', id })) remove()
              }}
            >
              Delete summary
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function Summaries({ first, ...actions }: Actions & { first: ConversationPreview[] }) {
  const [older, setOlder] = useState<ConversationPreview[]>([])
  const [more, setMore] = useState(first.length === 20)
  const entries = [...first, ...older]
  const last = entries.at(-1)
  async function loadMore() {
    if (!last) return
    const page = await actions.run({ type: 'history', before: last.id })
    if (!page?.history) return
    setOlder([...older, ...page.history])
    setMore(page.history.length === 20)
  }

  return (
    <>
      {!entries.length && <p>No call summaries yet.</p>}
      {entries.map((entry) => (
        <SummaryRow
          key={entry.id + entry.status}
          entry={entry}
          {...actions}
          remove={() => setOlder((items) => items.filter((item) => item.id !== entry.id))}
        />
      ))}
      {more && last && (
        <button className="plain" disabled={actions.busy} onClick={loadMore}>
          Load older calls
        </button>
      )}
    </>
  )
}

export function History({ state, refresh, run, busy }: HistoryProps) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [tab, select] = useState<'tasks' | 'calls'>()
  const [refreshing, setRefreshing] = useState(false)
  const { tasks = [], history = [] } = state
  const active = tasks.some(working) || history.some((entry) => entry.status === 'summarizing')
  const actions = { run, busy: busy || refreshing }
  function close() {
    select(undefined)
    requestAnimationFrame(() => trigger.current?.focus())
  }
  async function reload() {
    setRefreshing(true)
    try {
      await refresh()
    } finally {
      setRefreshing(false)
    }
  }
  return (
    <>
      <button
        ref={trigger}
        className="icon history-trigger"
        data-active={active}
        aria-label="Activity"
        title={active ? 'Activity · Work in progress' : 'Activity'}
        onClick={() => {
          select(tasks.length ? 'tasks' : 'calls')
          void reload()
        }}
      >
        <HistoryIcon aria-hidden="true" />
      </button>
      {tab && (
        <Dialog title="Your activity" close={close}>
          <div className="activity-view">
            <small className="row">
              <LockKeyhole aria-hidden="true" /> Private to {firstName(state.names[state.role])} ·{' '}
              {state.project}
            </small>
            <div className="activity-tabs">
              <div className="segmented">
                <button aria-pressed={tab === 'tasks'} onClick={() => select('tasks')}>
                  Tasks
                </button>
                <button aria-pressed={tab === 'calls'} onClick={() => select('calls')}>
                  Call summaries
                </button>
              </div>
              <button
                className="icon"
                disabled={actions.busy}
                aria-label="Refresh activity"
                onClick={reload}
              >
                <RefreshCw aria-hidden="true" className={refreshing ? 'spin' : undefined} />
              </button>
            </div>
            {tab === 'tasks' ? (
              <>
                {!tasks.length && <p>No tasks yet.</p>}
                {tasks.map((task) => (
                  <TaskRow key={task.id} task={task} {...actions} />
                ))}
              </>
            ) : (
              <Summaries
                key={history.map((entry) => entry.id).join(',')}
                first={history}
                {...actions}
              />
            )}
          </div>
        </Dialog>
      )}
    </>
  )
}
