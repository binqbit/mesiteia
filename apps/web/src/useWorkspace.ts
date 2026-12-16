import { useCallback, useEffect, useRef, useState } from 'react'
import type { Action, State } from '../../../libs/common/contract'
import { AccessError, describeError, request } from './api'
import type { Page, Run } from './ui'

// A plan and the facts used to make it can expire between server reads.
function currentSnapshot(state: State, now: number): State {
  return {
    ...state,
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
  ]
  return Math.min(...deadlines.flatMap((deadline) => (deadline ? [Date.parse(deadline)] : [])))
}

export function useWorkspace() {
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
  const retry = useRef<{ action: Action; id: ReturnType<typeof crypto.randomUUID> }>()

  const block = useCallback((reason: unknown) => {
    if (reason instanceof AccessError) {
      retry.current = undefined
      setState(undefined)
    }
    setProblem(describeError(reason))
  }, [])

  const refresh = useCallback(async () => {
    if (locked.current || document.hidden || !navigator.onLine) return
    const version = ++sequence.current
    reading.current = true
    try {
      const result = await request()
      if (version === sequence.current) {
        setState(currentSnapshot(result.state, Date.now()))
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
  }, [block])

  const pending = state?.standups.some((run) => run.status === 'pending')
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
    check()
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    window.addEventListener('offline', check)
    return () => {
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
      if (locked.current) return
      locked.current = true
      reading.current = false
      const version = ++sequence.current
      const last = retry.current
      const id =
        last && JSON.stringify(last.action) === JSON.stringify(action)
          ? last.id
          : crypto.randomUUID()
      setBusy(true)
      setToast('')
      setError('')
      try {
        const result = await request(action, id)
        retry.current = undefined
        setState(currentSnapshot(result.state, Date.now()))
        if (action.type === 'reset') {
          setEpoch((value) => value + 1)
          setPage('assistant')
        }
        if (success) setToast(success)
        return result
      } catch (reason) {
        if (reason instanceof AccessError) block(reason)
        else {
          // A network failure can arrive after the command was committed.
          retry.current =
            reason instanceof TypeError || reason instanceof DOMException
              ? { action, id }
              : undefined
          setError(describeError(reason))
        }
      } finally {
        locked.current = false
        setBusy(false)
        setChecking(false)
        if (version !== sequence.current) void refresh()
      }
    },
    [refresh, block],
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
