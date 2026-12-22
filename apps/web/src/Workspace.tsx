import { useState } from 'react'
import {
  ArrowRight,
  AudioLines,
  Check,
  ChevronRight,
  ChevronsUpDown,
  CircleHelp,
  Layers,
  LogOut,
  LoaderCircle,
  FolderKanban,
  LockKeyhole,
  Menu,
  NotebookPen,
  RotateCcw,
  SquarePen,
  UsersRound,
} from 'lucide-react'
import { type Page, type ScreenProps, Avatar, Dialog, firstName, teammates } from './ui'
import { demoWorkspaces } from '../../../libs/common/workspaces'
import type { WorkspaceAccess } from './session'
import type { RefreshRequired } from './api'
import { ThemeToggle } from './Theme'
import { Privacy } from './Privacy'
import { Assistant, type CallMode } from './Assistant'
import { History } from './History'
import { Notes } from './Notes'
import { Jira, Standups } from './Team'

const pages = {
  assistant: { label: 'Assistant', Icon: AudioLines },
  notes: { label: 'My notes', Icon: NotebookPen },
  standup: { label: 'Standup', Icon: UsersRound },
  jira: { label: 'Jira work', Icon: FolderKanban },
}

type Popup = 'handoff' | 'workspaces' | 'policy' | 'switch' | 'demo' | 'reset' | 'privacy'
export function Workspace({
  access,
  state,
  page,
  go,
  busy,
  run,
  refresh,
  checking,
  blocked,
}: ScreenProps & {
  access: WorkspaceAccess
  page: Page
  refresh: (refusal?: RefreshRequired) => Promise<void>
  checking: boolean
  blocked: boolean
}) {
  const [popup, setPopup] = useState<Popup>()
  const [mobileNav, setMobileNav] = useState(false)
  const [callMode, setCallMode] = useState<CallMode>(null)
  const [chatKey, setChatKey] = useState(0)
  const [cleared, markCleared] = useState(0)
  const demo = state.mode !== 'LIVE'
  const privateOnly = state.privateOnly
  const api = state.issues.find((task) => task.kind === 'search')
  const adapter = state.issues.find((task) => task.kind === 'adapter')
  const soloTask = state.role === 'maya' ? api : adapter
  const otherTask = state.role === 'maya' ? adapter : api
  const name = state.names[state.role]
  const peers = teammates(state)
  const visible = page === 'assistant' && !blocked
  const close = () => setPopup(undefined)
  const navigate = (target: Page) => {
    setMobileNav(false)
    close()
    go(target)
  }
  // The active call reserves its entire maximum up front. Show that hold
  // without turning it into a second warning about subsequent messages.
  const notice =
    state.notice ??
    (state.allowanceLow && callMode !== 'realtime'
      ? 'Your allowance is low. Keep messages short or save a note directly.' +
        (privateOnly ? '' : ' Standup still works.')
      : undefined)
  const screen = { state, go: navigate, run, busy }
  const updateNotes: ScreenProps['run'] = async (action, success) => {
    const result = await run(action, success)
    if (
      result &&
      ['forgetChat', 'forgetPersonal', 'forget', 'forgetTask', 'deleteConversation'].includes(
        action.type,
      )
    )
      markCleared((n) => n + 1)
    return result
  }
  const changeRole = async (role: typeof state.role) => {
    if (await run({ type: 'switch', role }, 'Switched to ' + firstName(state.names[role]))) close()
  }
  const switchPerson = () => (peers.length === 1 ? changeRole(peers[0]) : setPopup('switch'))

  const nav = (
    <>
      <button className="brand" onClick={() => navigate('assistant')}>
        <img src="./mark.svg" width="35" alt="" />
        Mesiteia
      </button>
      {demo && (
        <button
          className="space-picker"
          onClick={() => {
            setMobileNav(false)
            setPopup('workspaces')
          }}
          aria-label={'Switch workspace, ' + state.project}
        >
          <Layers />
          {state.project}
          <ChevronsUpDown />
        </button>
      )}
      {!demo && access.chooseJira && (
        <button
          className="space-picker"
          disabled={busy || !!callMode}
          onClick={() => {
            setMobileNav(false)
            setPopup('handoff')
          }}
        >
          <Layers />
          Change Jira work
          <ChevronsUpDown />
        </button>
      )}
      <nav aria-label="Workspace">
        {Object.entries(pages)
          .filter(([key]) => !privateOnly || key === 'assistant' || key === 'notes')
          .map(([key, { label, Icon }]) => (
            <button
              key={key}
              onClick={() => navigate(key as Page)}
              aria-current={page === key ? 'page' : undefined}
            >
              <Icon />
              {label}
              {key === 'notes' && state.notes.length > 0 && (
                <span className="count">{state.notes.length}</span>
              )}
              {key === 'standup' && state.standups[0]?.status === 'pending' && (
                <LoaderCircle className="spin" />
              )}
            </button>
          ))}
      </nav>
      <div className="side-footer">
        {demo && (
          <button
            className="guide"
            onClick={() => {
              setMobileNav(false)
              setPopup('demo')
            }}
          >
            <span>
              <CircleHelp /> Explore the demo <ChevronRight />
            </span>
            <small>Try a teammate’s view.</small>
          </button>
        )}
        <button
          className="profile"
          onClick={() => {
            setMobileNav(false)
            setPopup(demo ? 'switch' : 'privacy')
          }}
        >
          <Avatar role={state.role} name={name} />
          <span>
            <strong>{name}</strong>
            <small>{state.project}</small>
          </span>
          {demo && <ChevronsUpDown />}
        </button>
      </div>
    </>
  )
  return (
    <div className="app">
      <aside>{nav}</aside>
      {mobileNav && (
        <Dialog title="Workspace" close={() => setMobileNav(false)}>
          <div className="mobile-nav">{nav}</div>
        </Dialog>
      )}
      <main>
        <header className="toolbar">
          <button
            className="icon mobile-only"
            aria-label="Open navigation"
            onClick={() => setMobileNav(true)}
          >
            <Menu />
          </button>
          <strong>{pages[page].label}</strong>
          <div className="right">
            {demo && (
              <button className="demo-label" onClick={() => setPopup('demo')}>
                <span />
                {state.mode === 'DEMO' ? 'Demo' : 'Test'}
                <span className="desktop"> mode</span>
              </button>
            )}
            {!!(state.tasks?.length || state.history?.length) && (
              <History {...screen} run={updateNotes} refresh={refresh} />
            )}
            <ThemeToggle />
            {visible && !callMode && (
              <button
                className="plain"
                onClick={() => setChatKey((key) => key + 1)}
                disabled={busy}
                aria-label="New chat"
              >
                <SquarePen />
                <span className="desktop">New chat</span>
              </button>
            )}
            {demo && (
              <button
                className="mobile-only"
                aria-label="Switch person"
                onClick={() => setPopup('switch')}
              >
                <Avatar name={name} role={state.role} />
              </button>
            )}
          </div>
        </header>
        {!demo && !access.solo && visible && !callMode && api && adapter && (
          <small className="allowance jira-current">
            Jira Cloud · {api.key} blocks {adapter.key} · Read-only
          </small>
        )}
        {access.solo && (
          <small className="allowance jira-current">
            Jira Cloud · Solo rehearsal{soloTask && ' · ' + soloTask.key}
          </small>
        )}
        {notice && (
          <div className="notice" role="status">
            {notice}
          </div>
        )}
        {state.allowance && (
          <small className="allowance">
            {state.allowance}
            {callMode === 'realtime' &&
              state.voiceBudgetLow &&
              ' · This call reserves funds until usage is confirmed.'}
          </small>
        )}
        <Assistant
          scope={{ workspace: access.workspace, selection: access.selection, role: state.role }}
          solo={access.solo}
          cleared={cleared}
          onCallChange={setCallMode}
          {...screen}
          key={JSON.stringify([chatKey, state.issues.map((issue) => issue.key).sort()])}
          refresh={refresh}
          visible={visible}
          privacy={() => setPopup('privacy')}
        />
        {checking && (
          <div className="loader" role="status">
            <LoaderCircle className="spin" />
            Checking access…
          </div>
        )}
        {!checking && page === 'notes' && <Notes {...screen} run={updateNotes} />}
        {!checking && page === 'standup' && (
          <Standups {...screen} refresh={refresh} switchRole={demo ? switchPerson : undefined} />
        )}
        {!checking && page === 'jira' && <Jira {...screen} refresh={refresh} />}
      </main>
      {popup === 'handoff' && access.chooseJira && (
        <Dialog title="Change Jira work?" close={close}>
          <p>
            Changing work clears this chat and any unsent draft. Your saved notes stay available
            when you return.
          </p>
          {access.switchSolo && otherTask && (
            <button className="primary" onClick={access.switchSolo} disabled={busy || !!callMode}>
              Open {otherTask.key} assistant <ArrowRight />
            </button>
          )}
          <footer>
            <button className="plain" onClick={close}>
              Cancel
            </button>
            <button
              className={access.switchSolo && otherTask ? 'secondary' : 'primary'}
              onClick={access.chooseJira}
            >
              {privateOnly ? 'Choose Jira work' : 'Choose another handoff'}
            </button>
          </footer>
        </Dialog>
      )}
      {popup === 'workspaces' && (
        <Dialog title="Switch workspace" close={close}>
          <p>
            Each demo workspace keeps its own memory, standups and plans. Switching ends this chat
            or call.
          </p>
          {demoWorkspaces.map((item) => (
            <button
              key={item.id}
              className="person row"
              disabled={busy || access.workspace === item.id}
              onClick={() => void access.change(item.id)}
            >
              <Layers />
              <span>
                {item.label}
                <small>{item.prefix} · Demo workspace</small>
              </span>
              {access.workspace === item.id ? <Check /> : <ArrowRight />}
            </button>
          ))}
          <footer>
            <button className="plain" disabled={busy} onClick={() => void access.change(null)}>
              <LogOut />
              Log out
            </button>
          </footer>
        </Dialog>
      )}
      {popup === 'switch' && (
        <Dialog title="Switch person" close={close}>
          <p>
            Each demo participant has separate notes and a personal plan. Switching ends your
            current chat or call.
          </p>
          {[state.role, ...peers].map((role) => (
            <button
              className="person row"
              key={role}
              disabled={busy || role === state.role}
              onClick={() => changeRole(role)}
            >
              <Avatar name={state.names[role]} role={role} />
              <span>
                {state.names[role]}
                <small>
                  {role === 'maya'
                    ? 'Search API'
                    : role === 'sam'
                      ? 'Search adapter'
                      : 'Project member'}
                </small>
              </span>
              {role === state.role ? <Check /> : <ArrowRight />}
            </button>
          ))}
          <footer>
            <button className="plain" disabled={busy} onClick={() => void access.change(null)}>
              <LogOut />
              Log out
            </button>
            <button className="secondary" onClick={() => setPopup('workspaces')}>
              Switch workspace
            </button>
          </footer>
        </Dialog>
      )}
      {popup === 'demo' && (
        <Dialog title="Explore the demo" close={close}>
          <p>
            Maya owns the search API. Sam needs it to build the adapter. Jira still shows the
            adapter as blocked. Can Sam start today?
          </p>
          <ol className="steps">
            <li>Run standup. Read your plan and switch people to see the other side.</li>
            <li>
              As Maya, edit the search note to say “The format is stable, but the cursor will
              change.” Review the preview and share it again.
            </li>
            <li>Run standup again as Sam. Compare the new plan with the same Jira tasks.</li>
          </ol>
          <p className="muted">
            People and Jira data are simulated. This workspace saves your changes.{' '}
            {state.openai ? 'Chat uses OpenAI.' : 'Chat uses local rules.'}{' '}
            {state.realtime && 'Calls use OpenAI Realtime.'}
          </p>
          <footer>
            <button className="plain" onClick={() => setPopup('reset')}>
              <RotateCcw />
              Reset demo
            </button>
            <button className="primary" onClick={() => navigate('standup')}>
              Open standup <ArrowRight />
            </button>
          </footer>
        </Dialog>
      )}
      {popup === 'reset' && (
        <Dialog title="Reset the demo?" close={close}>
          <p>
            This clears everyone’s notes, summaries, tasks, messages and plans in this workspace.
            The demo starts over with the same remaining allowance.
          </p>
          {callMode && <p role="status">End your call before resetting the demo.</p>}
          <footer>
            <button className="secondary" onClick={close}>
              Cancel
            </button>
            <button
              className="primary danger"
              disabled={busy || !!callMode}
              onClick={() => run({ type: 'reset' }, 'Demo reset')}
            >
              Reset demo
            </button>
          </footer>
        </Dialog>
      )}
      {popup === 'policy' && <Privacy demo={demo} close={close} />}
      {popup === 'privacy' && (
        <Dialog title="Personal memory" close={close}>
          {privateOnly ? (
            <p>
              <LockKeyhole /> Only you can access this notebook. Chat, call summaries and notes stay
              separate from your Jira projects. Review call summaries and tasks in Activity.
            </p>
          ) : (
            <p>
              <LockKeyhole /> Your agent can share clear work updates, blockers and availability for
              48 hours. My notes shows the exact wording. Withdraw sharing there at any time.
              Activity holds private call summaries and tasks.
            </p>
          )}
          {state.openai && (
            <p>
              OpenAI can receive your message, a file excerpt, up to six notes, personal summaries,{' '}
              {privateOnly ? 'and task updates.' : 'task updates, linked work and your plan.'} A
              follow-up can include one previous typed exchange and a short recap of this chat’s
              topic.
            </p>
          )}
          {!state.openai && (
            <p>
              Rule-based chat understands a few work updates. To save a note, try “Remember I’m away
              on Friday.”{!privateOnly && ' Your team can see that you’re unavailable that day.'}
            </p>
          )}
          <p>
            A new chat clears the screen. Review summaries by date or remove chat memory in My notes
            → Memory.
            {!privateOnly && ' Say “Keep this private” to keep an update out of team discussions.'}
          </p>
          <footer>
            <button className="plain" onClick={() => setPopup('policy')}>
              Privacy policy
            </button>
            <button className="primary" onClick={() => navigate('notes')}>
              Review my notes <ArrowRight />
            </button>
          </footer>
        </Dialog>
      )}
    </div>
  )
}
