import { useCallback, useEffect, useRef, useState } from 'react'
import type { DemoWorkspace } from '../../../libs/common/workspaces'
import { describeError, hosted, session, type RequestScope } from './api'

export type WorkspaceAccess = Pick<RequestScope, 'workspace' | 'selection'> & {
  chooseJira?: () => void
  switchSolo?: () => void
  solo?: boolean
  change: (workspace: DemoWorkspace | null) => Promise<void>
}

type Page =
  { kind: 'home' } | { kind: 'loading' } | { kind: 'workspace'; workspace: DemoWorkspace | null }

const workspaceHash = '#/workspace'
const home: Page = { kind: 'home' }
const loading: Page = { kind: 'loading' }
const forge: Page = { kind: 'workspace', workspace: null }

// Only an opaque, HttpOnly cookie can restore the local session. The URL is navigation only.
export function useSession() {
  const [page, setPage] = useState<Page>(() =>
    hosted ? forge : location.hash === workspaceHash ? loading : home,
  )
  const [error, setError] = useState('')
  const sequence = useRef(0)
  const leave = useCallback(() => {
    if (hosted) return
    sequence.current++
    history.replaceState(null, '', location.pathname + location.search)
    setPage(home)
    setError('')
  }, [])
  const restore = useCallback(async () => {
    if (hosted) return
    const ticket = ++sequence.current
    setError('')
    if (location.hash !== workspaceHash) {
      setPage(home)
      return
    }
    setPage(loading)
    try {
      const { workspace } = await session()
      if (ticket !== sequence.current) return
      if (workspace) setPage({ kind: 'workspace', workspace })
      else leave()
    } catch (reason) {
      if (ticket === sequence.current) setError(describeError(reason))
    }
  }, [leave])
  useEffect(() => {
    void restore()
    window.addEventListener('hashchange', restore)
    return () => {
      sequence.current++
      window.removeEventListener('hashchange', restore)
    }
  }, [restore])
  const change = useCallback(
    async (target: DemoWorkspace | null) => {
      if (hosted) return
      const ticket = ++sequence.current
      setError('')
      setPage(loading)
      try {
        const { workspace } = await session(target)
        if (ticket !== sequence.current) return
        if (!workspace) {
          leave()
          return
        }
        history.replaceState(null, '', workspaceHash)
        setPage({ kind: 'workspace', workspace })
        window.scrollTo(0, 0)
      } catch (reason) {
        if (ticket === sequence.current) {
          leave()
          setError(describeError(reason))
        }
      }
    },
    [leave],
  )

  return { page, change, leave, error, restore }
}
