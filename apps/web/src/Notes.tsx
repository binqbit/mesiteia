import { useState } from 'react'
import {
  Clock3,
  LockKeyhole,
  NotebookPen,
  Pencil,
  Plus,
  Search,
  Share2,
  Trash2,
} from 'lucide-react'
import type { Note } from '../../../libs/common/contract'
import { dateLabel, Dialog, firstName, teammates, type ScreenProps } from './ui'
import { Memory } from './Memory'
import './coordination.css'

type Edit =
  | { kind: 'create' }
  | { kind: 'edit' | 'share' | 'forget'; id: string; updatedAt: string; sharedUntil?: string }
const hours = [1, 8, 24] as const
const shared = (note: Note) => !!note.sharedUntil
const sources = { chat: 'Chat', manual: 'Written note', voice: 'Call' }

export function Notes({ state, run, busy }: ScreenProps) {
  const [tab, setTab] = useState<'all' | 'shared' | 'memory'>('all')
  const [query, setQuery] = useState('')
  const [edit, setEdit] = useState<Edit>()
  const [draft, setDraft] = useState('')
  const [duration, setDuration] = useState<(typeof hours)[number]>(8)
  const peers = teammates(state)
  const audience = peers.length === 1 ? firstName(state.names[peers[0]]) : 'the team'
  const found = state.notes.find((note) => edit && edit.kind !== 'create' && note.id === edit.id)
  const filtered = state.notes.filter(
    (note) =>
      (tab === 'all' || shared(note)) &&
      (tab === 'all' ? note.text : note.preview.join(' '))
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  )
  const start = (kind: 'edit' | 'share' | 'forget', note: Note) => {
    setDraft(kind === 'edit' ? note.text : '')
    setEdit({ kind, id: note.id, updatedAt: note.updatedAt, sharedUntil: note.sharedUntil })
  }
  const close = () => {
    setEdit(undefined)
    setDraft('')
  }

  async function save() {
    if (!draft.trim()) return
    const result = await run(
      { type: 'save', text: draft.trim(), id: found?.id },
      'Private note saved',
    )
    if (result) {
      setTab('all')
      setQuery('')
      close()
    }
  }

  return (
    <div className="scroll">
      <section className="content">
        <header className="page-head">
          <div>
            <h1>My notes</h1>
            <p>
              {state.privateOnly
                ? 'Only you can view these notes.'
                : 'Review what stays private and what your agent can share.'}
            </p>
          </div>
          <button className="primary" onClick={() => setEdit({ kind: 'create' })}>
            <Plus />
            New note
          </button>
        </header>
        <div className="filters notes-filters">
          <div className="segmented">
            <button aria-pressed={tab === 'all'} onClick={() => setTab('all')}>
              All notes
            </button>
            {!state.privateOnly && (
              <button aria-pressed={tab === 'shared'} onClick={() => setTab('shared')}>
                Shared details
              </button>
            )}
            {state.context && (
              <button aria-pressed={tab === 'memory'} onClick={() => setTab('memory')}>
                Memory
              </button>
            )}
          </div>
          {tab !== 'memory' && (
            <label className="search">
              <Search />
              <input
                type="search"
                aria-label="Search notes"
                placeholder="Search notes"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          )}
        </div>
        {tab === 'memory' && state.context && (
          <Memory current={state.context} busy={busy} run={run} key={state.context.today.start} />
        )}
        {tab === 'shared' && (
          <p className="muted">
            In standups and replies to teammates, your agent can share clear work updates from chat
            and calls for 48 hours. Notes you write here stay private until you share them.
          </p>
        )}
        {tab !== 'memory' &&
          filtered.map((note) => (
            <article className="panel note" key={note.id}>
              <div className="row meta">
                <span>{sources[note.source]}</span> ·{' '}
                <time dateTime={note.updatedAt}>{dateLabel(note.updatedAt)}</time>
                {shared(note) ? (
                  <span className="tag green">
                    <Share2 />
                    {note.automatic ? 'Shared automatically' : 'Details shared'}
                  </span>
                ) : (
                  <span className="tag">
                    <LockKeyhole />
                    Private
                  </span>
                )}
              </div>
              {tab === 'all' ? (
                <>
                  <p className="note-text">{note.text}</p>
                  {shared(note) && (
                    <small className="shared-wording">
                      <strong>What teammates see</strong> {note.preview.join(' ')}
                    </small>
                  )}
                </>
              ) : (
                <ul>
                  {note.preview.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              )}
              {shared(note) && note.sharedUntil && (
                <small className="row muted">
                  <Clock3 />
                  For {audience} until {dateLabel(note.sharedUntil, true)}
                </small>
              )}
              <footer>
                {tab === 'all' && (
                  <>
                    <button className="plain" onClick={() => start('edit', note)}>
                      <Pencil />
                      Edit
                    </button>
                    <button className="plain" onClick={() => start('forget', note)}>
                      <Trash2 />
                      Delete
                    </button>
                  </>
                )}
                {!state.privateOnly && (
                  <button className="plain accent" onClick={() => start('share', note)}>
                    <Share2 />
                    {shared(note) ? 'Review sharing' : 'Preview & share'}
                  </button>
                )}
              </footer>
            </article>
          ))}
        {tab !== 'memory' && !filtered.length && (
          <div className="blank">
            <NotebookPen />
            <h2>
              {query
                ? 'No matching notes'
                : tab === 'shared'
                  ? 'Nothing shared yet'
                  : 'Your notebook is ready'}
            </h2>
            <p>
              {query
                ? 'Try a shorter search.'
                : tab === 'shared'
                  ? 'Open a note to review what you can share.'
                  : 'Save your first note here or talk to your assistant.'}
            </p>
          </div>
        )}
      </section>
      {edit && (
        <Dialog
          title={
            {
              create: 'New note',
              edit: 'Edit note',
              share: 'Sharing details',
              forget: 'Delete this note?',
            }[edit.kind]
          }
          close={close}
        >
          {edit.kind !== 'create' && (!found || found.updatedAt !== edit.updatedAt) ? (
            <p>This note changed. Close and open the latest version before continuing.</p>
          ) : edit.kind === 'share' && edit.sharedUntil !== found?.sharedUntil ? (
            <p role="status">
              Sharing changed or expired. Close this preview and reopen it to review the current
              permissions.
            </p>
          ) : edit.kind === 'create' || edit.kind === 'edit' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void save()
              }}
            >
              <p>
                {found && shared(found)
                  ? 'Editing withdraws shared details and invalidates affected plans. Review the updated note before sharing again.'
                  : 'Only you can see the original note.'}
              </p>
              <textarea
                aria-label="Note"
                rows={6}
                placeholder="What would you like to remember?"
                maxLength={2000}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <small className="muted">{draft.length} / 2,000</small>
              <footer>
                <button className="secondary" type="button" onClick={close}>
                  Cancel
                </button>
                <button
                  className="primary"
                  disabled={busy || !draft.trim() || draft.trim() === found?.text}
                >
                  Save note
                </button>
              </footer>
            </form>
          ) : (
            found &&
            (edit.kind === 'forget' ? (
              <>
                <blockquote className="delete-target">{found.text}</blockquote>
                <p>
                  {shared(found)
                    ? 'Deleting this note withdraws its shared details and invalidates affected plans. '
                    : 'This removes the note and updates your summaries. '}
                  {!state.privateOnly && 'Information someone already saw cannot be recalled.'}
                </p>
                <footer>
                  <button className="secondary" onClick={close}>
                    Cancel
                  </button>
                  <button
                    className="primary danger"
                    disabled={busy}
                    onClick={async () => {
                      if (await run({ type: 'forget', id: found.id }, 'Note deleted')) close()
                    }}
                  >
                    Delete note
                  </button>
                </footer>
              </>
            ) : found.preview.length ? (
              <>
                <p>
                  Only these details can go to{' '}
                  <strong>{peers.map((role) => state.names[role]).join(', ')}</strong> through their
                  agents in {state.project}.
                </p>
                <ul className="preview">
                  {found.preview.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
                {shared(found) && found.sharedUntil ? (
                  <p>
                    Shared until {dateLabel(found.sharedUntil, true)}. Withdrawal stops future use
                    and invalidates affected plans.
                  </p>
                ) : !state.issues.length ? (
                  <p>Restore access to the linked Jira work before sharing this note.</p>
                ) : (
                  <div className="row share-duration">
                    Share for
                    <div className="segmented" role="group" aria-label="Sharing duration">
                      {hours.map((n) => (
                        <button
                          key={n}
                          aria-pressed={duration === n}
                          disabled={busy}
                          onClick={() => setDuration(n)}
                        >
                          {n}h
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <footer>
                  <button className="plain" onClick={close}>
                    Close
                  </button>
                  {shared(found) ? (
                    <button
                      className="primary danger"
                      disabled={busy}
                      onClick={async () => {
                        if (await run({ type: 'withdraw', id: found.id }, 'Sharing withdrawn'))
                          close()
                      }}
                    >
                      Withdraw sharing
                    </button>
                  ) : (
                    <button
                      className="primary"
                      disabled={busy || !state.issues.length}
                      onClick={async () => {
                        if (
                          await run(
                            { type: 'share', id: found.id, hours: duration },
                            'Details shared with ' + audience,
                          )
                        )
                          close()
                      }}
                    >
                      Share with {audience}
                    </button>
                  )}
                </footer>
              </>
            ) : (
              <>
                <p>
                  This note has no work details your agent can safely share. Keep it private, or
                  clarify the relevant dependency.
                </p>
                <footer>
                  <button className="secondary" onClick={close}>
                    Close
                  </button>
                  <button className="primary" onClick={() => start('edit', found)}>
                    Edit note
                  </button>
                </footer>
              </>
            ))
          )}
        </Dialog>
      )}
    </div>
  )
}
