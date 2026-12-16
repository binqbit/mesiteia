import { type ReactNode, useLayoutEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'
import type { Action, Result, Role, State } from '../../../libs/common/contract'

export type Page = 'assistant' | 'notes' | 'standup' | 'jira'
export type Run = (action: Action, success?: string) => Promise<Result | undefined>
export type ScreenProps = {
  state: State
  busy: boolean
  run: Run
  go: (page: Page) => void
}

export const roster = (state: State) => Object.keys(state.names) as Role[]
export const teammates = (state: State) => roster(state).filter((role) => role !== state.role)
export const firstName = (name: string) => name.trim().split(/\s+/)[0]
export const dateLabel = (iso: string, zone = false, timeZone?: string) =>
  new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
    ...(zone && { timeZoneName: 'short' }),
  })

export function Avatar({ name, role }: { name: string; role: Role }) {
  const initials = name
    .split(/\s+/)
    .map((word) => word[0])
    .slice(0, 2)
    .join('')
  return (
    <span className={'avatar ' + role} aria-hidden="true">
      {initials}
    </span>
  )
}

export function Dialog({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const labelId = useId()
  const pressedBackdrop = useRef(false)
  useLayoutEffect(() => {
    const dialog = ref.current!
    // React tries to focus editors before the native dialog is visible.
    // Let showModal choose the editor and restore the opener before unmount.
    const editor = dialog.querySelector('textarea')
    if (editor) editor.autofocus = true
    dialog.showModal()
    return () => dialog.close()
  }, [title])
  return (
    <dialog
      ref={ref}
      aria-labelledby={labelId}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onPointerDown={(event) => {
        pressedBackdrop.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        // Dragging a selection past the editor edge can target the backdrop.
        if (pressedBackdrop.current && event.target === event.currentTarget) close()
        pressedBackdrop.current = false
      }}
    >
      <div className="dialog-body">
        <header>
          <h2 id={labelId}>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
