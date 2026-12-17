import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { X } from 'lucide-react'
import { useSession, type WorkspaceAccess } from './session'
import { hosted } from './api'
import { JiraStart, type JiraEntry } from './JiraStart'
import { Landing } from './Landing'
import { useWorkspace } from './useWorkspace'
import { Workspace } from './Workspace'
import { VoiceTab } from './VoiceTab'
import { takeCallLink } from './voice/tab'
import '@fontsource-variable/manrope'
import '@fontsource-variable/newsreader/standard.css'
import './style.css'
import './entry.css'
import './call.css'
import './jira.css'

function Blocker({
  problem,
  refresh,
  chooseJira,
}: {
  problem: string
  refresh: () => Promise<void>
  chooseJira?: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="blocker"
      aria-label="Workspace access"
      onCancel={(event) => event.preventDefault()}
    >
      <div className="loading">
        <img src="./mark.svg" width="44" alt="Mesiteia" />
        <p role="status">{problem || 'Opening your workspace…'}</p>
        {problem && (
          <button className="secondary" onClick={refresh}>
            Try again
          </button>
        )}
        {problem && chooseJira && (
          <button className="plain" onClick={chooseJira}>
            Change Jira work
          </button>
        )}
      </div>
    </dialog>
  )
}

function PersonalWorkspace({
  access,
  onExpired,
}: {
  access: WorkspaceAccess
  onExpired: () => void
}) {
  const { state, page, go, run, busy, refresh, checking, epoch, problem, toast, error, dismiss } =
    useWorkspace(access, onExpired)
  const modal = error && document.querySelector('dialog[open] .dialog-body')
  return (
    <>
      {state && (
        <Workspace
          access={access}
          blocked={!!problem}
          key={state.project + state.role + state.mode + epoch}
          {...{ state, page, go, run, busy, refresh, checking }}
        />
      )}
      {(!state || problem) && (
        <Blocker problem={problem} refresh={refresh} chooseJira={access.chooseJira} />
      )}
      {modal
        ? createPortal(
            <p role="alert" className="warning">
              {error}
            </p>,
            modal,
          )
        : (toast || error) &&
          !problem && (
            <div className="toast" role={error ? 'alert' : 'status'}>
              {error || toast}
              <button className="icon" aria-label="Dismiss" onClick={dismiss}>
                <X />
              </button>
            </div>
          )}
    </>
  )
}

function Application() {
  const { page, change, leave, error, restore } = useSession()
  // Only the first open may follow a Jira issue shortcut. Explicitly
  // changing work must return to the picker instead of reopening that issue.
  const [entry, setEntry] = useState<JiraEntry | null>()
  if (hosted && !entry) return <JiraStart open={setEntry} showAssigned={entry === null} />
  if (page.kind === 'loading') return <Blocker problem={error} refresh={restore} />
  if (page.kind === 'home') return <Landing enter={change} error={error} />
  const chosen = entry && entry !== 'fixed' ? entry : undefined
  const other = chosen?.other
  return (
    <PersonalWorkspace
      key={page.workspace ?? chosen?.selection.ticket ?? 'forge'}
      access={{
        workspace: page.workspace,
        change,
        ...(chosen && {
          selection: chosen.selection,
          solo: chosen.solo,
          chooseJira: () => setEntry(null),
          ...(chosen.solo &&
            other && {
              switchSolo: () => setEntry({ solo: true, selection: other, other: chosen.selection }),
            }),
        }),
      }}
      onExpired={leave}
    />
  )
}

const screen =
  location.pathname === '/voice/' ? <VoiceTab actions={takeCallLink()} /> : <Application />
createRoot(document.getElementById('root')!).render(screen)
