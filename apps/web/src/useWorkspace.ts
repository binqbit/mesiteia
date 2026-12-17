import { useCallback, useEffect, useRef, useState } from 'react'
import type { Action, State } from '../../../libs/common/contract'
import {
  AccessError,
  RefreshRequired,
  SessionEnded,
  describeError,
  hosted,
  request,
  type RequestScope,
} from './api'
import type { Page, Run } from './ui'

// A plan and the facts used to make it can expire between server reads.
function currentSnapshot(state: State, now: number): State {
  const linked = state.issues.length > 0
  const expired = state.notes.some((n) => n.sharedUntil && Date.parse(n.sharedUntil) <= now)
  const context = state.context
  const briefingActive = linked && context?.briefingUntil && Date.parse(context.briefingUntil) > now
  return {
    ...state,
    context: context && {
      ...context,
      ...(!briefingActive && { briefing: undefined, briefingUntil: undefined }),
      personal: linked
        ? context.personal?.filter((item) => !item.until || Date.parse(item.until) > now)
        : undefined,
    },
    preparation: linked && !expired ? state.preparation : undefined,
    exchanges: linked
      ? state.exchanges?.filter((exchange) => Date.parse(exchange.validUntil) > now)
      : undefined,
    notes: state.notes.map((note) =>
      note.sharedUntil && Date.parse(note.sharedUntil) > now
        ? note
        : { ...note, sharedUntil: undefined },
    ),
    standups: state.standups.map((run) =>
      run.status === 'ready' && (!state.issues.length || Date.parse(run.validUntil) <= now)
        ? { id: run.id, status: 'outdated', createdAt: run.createdAt }
        : run,
    ),
  }
}

function nextExpiry(state: State) {
  const deadlines = [
    ...state.notes.map((n) => n.sharedUntil),
    ...state.standups.map((s) => s.validUntil),
    state.context?.briefingUntil,
    ...(state.context?.personal ?? []).map((item) => item.until),
    ...(state.exchanges ?? []).map((exchange) => exchange.validUntil),
  ]
  return Math.min(...deadlines.flatMap((deadline) => (deadline ? [Date.parse(deadline)] : [])))
}

// Keep only a digest of an unresolved intent. An ambiguous response can mean
// the server has already saved the note or charged the workspace.
async function intentKey(state: State, action: Action) {
  const payload = JSON.stringify([state.mode, state.project, state.role, action])
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

// Set the calendar on first entry for each person. Never overwrite it during
// a later visit from another browser or while travelling.
async function withCalendar(state: State, scope: RequestScope) {
  if (!state.context || state.timeZone) return state
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (!timeZone) return state
  try {
    return (await request({ ...scope, role: state.role }, { type: 'timeZone', timeZone })).state
  } catch (reason) {
    if (reason instanceof AccessError) throw reason
    return state
  }
}

export function useWorkspace({ workspace, selection }: RequestScope, onExpired: () => void) {
  const [state, setState] = useState<State>()
  const [page, setPage] = useState<Page>('assistant')
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(false)
  const [epoch, setEpoch] = useState(0)
  const [problem, setProblem] = useState('')
  const [toast, setToast] = useState('')
  const [error, setError] = useState('')
  const locked = useRef(false)
  const reading = useRef(false)
  const sequence = useRef(0)
  const active = useRef(true)
  const pendingIds = useRef(new Map<string, ReturnType<typeof crypto.randomUUID>>())

  const block = useCallback(
    (reason: unknown) => {
      if (reason instanceof SessionEnded) onExpired()
      if (reason instanceof AccessError) {
        setState(undefined)
      }
      setProblem(describeError(reason))
    },
    [onExpired],
  )

  const refresh = useCallback(
    async (refusal?: RefreshRequired) => {
      if (!active.current) return
      if (refusal instanceof RefreshRequired) {
        // Hide the old plan and work before re-reading. A command in flight will
        // do the read when it releases the lock, even if the tab is still open.
        sequence.current++
        block(refusal)
        setError(refusal.message)
      }
      if (locked.current || document.hidden || !navigator.onLine) return
      const version = ++sequence.current
      reading.current = true
      try {
        const result = await request({ workspace, selection })
        if (version !== sequence.current) return
        const current = await withCalendar(result.state, { workspace, selection })
        if (version === sequence.current) {
          setState(currentSnapshot(current, Date.now()))
          setProblem('')
        }
      } catch (reason) {
        if (version === sequence.current) block(reason)
      } finally {
        if (version === sequence.current) {
          reading.current = false
          setChecking(false)
        }
      }
    },
    [block, workspace, selection],
  )

  const pending =
    state?.standups.some((run) => run.status === 'pending') ||
    state?.tasks?.some((task) => ['accepted', 'planning', 'running'].includes(task.status)) ||
    state?.history?.some((item) => item.status === 'summarizing')
  useEffect(() => {
    // Preserve drafts in memory behind the access check on each return.
    function check() {
      if (document.hidden || !navigator.onLine) {
        sequence.current++
        setProblem(
          navigator.onLine
            ? 'Refreshing your workspace…'
            : 'You’re offline. Reconnect to see your workspace.',
        )
      } else void refresh()
    }
    active.current = true
    check()
    function onFocus() {
      if (!reading.current) void refresh()
    }
    if (hosted) window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    window.addEventListener('offline', check)
    return () => {
      // A late 401 from this workspace must not sign the user out of the next one.
      active.current = false
      sequence.current++
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
      window.removeEventListener('offline', check)
    }
  }, [refresh])

  useEffect(() => {
    const timer = setInterval(
      () => {
        if (!reading.current) void refresh()
      },
      pending ? 1600 : 30000,
    )
    return () => clearInterval(timer)
  }, [pending, refresh])

  useEffect(() => {
    if (!state) return
    const expiry = nextExpiry(state)
    if (!Number.isFinite(expiry)) return
    const timer = setTimeout(
      () => {
        setState((previous) => previous && currentSnapshot(previous, Date.now()))
        void refresh()
      },
      Math.max(0, expiry - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [state, refresh])

  useEffect(() => {
    if (!toast && !error) return
    const timer = setTimeout(() => {
      setToast('')
      setError('')
    }, 5200)
    return () => clearTimeout(timer)
  }, [toast, error])

  const run: Run = useCallback(
    async (action, success) => {
      if (!state || locked.current) return
      locked.current = true
      reading.current = false
      const version = ++sequence.current
      setBusy(true)
      setToast('')
      setError('')
      try {
        const key = await intentKey(state, action)
        const id = pendingIds.current.get(key) ?? crypto.randomUUID()
        pendingIds.current.set(key, id)
        const result = await request({ workspace, selection, role: state.role }, action, id)
        pendingIds.current.delete(key)
        const current =
          action.type === 'reset' || action.type === 'switch'
            ? await withCalendar(result.state, { workspace, selection })
            : result.state
        setState(currentSnapshot(current, Date.now()))
        if (action.type === 'reset') {
          pendingIds.current.clear()
          setEpoch((value) => value + 1)
          setPage('assistant')
        }
        if (success) setToast(result.reply ?? success)
        return result
      } catch (reason) {
        if (!active.current) return
        if (reason instanceof RefreshRequired) void refresh(reason)
        else if (reason instanceof AccessError) block(reason)
        else setError(describeError(reason))
      } finally {
        locked.current = false
        setBusy(false)
        setChecking(false)
        if (version !== sequence.current) void refresh()
      }
    },
    [refresh, block, state, workspace, selection],
  )

  function go(next: Page) {
    setPage(next)
    if (next !== 'assistant' && !locked.current && !document.hidden) {
      setChecking(true)
      void refresh()
    }
  }

  return {
    state,
    page,
    checking,
    busy,
    epoch,
    problem,
    toast,
    error,
    go,
    run,
    refresh,
    dismiss: () => {
      setToast('')
      setError('')
    },
  }
}
