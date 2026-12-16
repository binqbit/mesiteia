import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { X } from 'lucide-react'
import { useSession, type WorkspaceAccess } from './session'
import { Landing } from './Landing'
import { useWorkspace } from './useWorkspace'
import { Workspace } from './Workspace'
import '@fontsource-variable/manrope'
import '@fontsource-variable/newsreader/standard.css'
import './style.css'
import './entry.css'
import './call.css'

function Blocker({ problem, refresh }: { problem: string; refresh: () => Promise<void> }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} className="blocker" onCancel={(event) => event.preventDefault()}>
      <div className="loading">
        <img src="./mark.svg" width="44" alt="Mesiteia" />
        <p role="status">{problem || 'Opening your workspace…'}</p>
        {problem && (
          <button className="secondary" onClick={refresh}>
            Try again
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
    useWorkspace(access.workspace, onExpired)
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
      {(!state || problem) && <Blocker problem={problem} refresh={refresh} />}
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
  if (page.kind === 'loading') return <Blocker problem={error} refresh={restore} />
  if (page.kind === 'home') return <Landing enter={change} error={error} />
  return (
    <PersonalWorkspace
      key={page.workspace ?? 'forge'}
      access={{ workspace: page.workspace, change }}
      onExpired={leave}
    />
  )
}

createRoot(document.getElementById('root')!).render(<Application />)
