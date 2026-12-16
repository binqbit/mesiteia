import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react'
import { Check, Moon, Sun, SunMoon } from 'lucide-react'

const options = [
  { id: 'system', label: 'System', Icon: SunMoon },
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'dark', label: 'Dark', Icon: Moon },
] as const
type Choice = (typeof options)[number]['id']

declare global {
  interface Window {
    mesiteiaTheme: {
      current(): Choice
      subscribe(notify: () => void): () => void
      choose(value: Choice): void
    }
  }
}

export function ThemeToggle() {
  const theme = window.mesiteiaTheme
  const selected = useSyncExternalStore(theme.subscribe, theme.current)
  const active = options.find((option) => option.id === selected)!
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuId = useId()

  useLayoutEffect(() => {
    if (!open) return
    menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus()
  }, [open])

  function close() {
    setOpen(false)
    button.current?.focus()
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(event.currentTarget.querySelectorAll('button'))
    const index = items.indexOf(event.target as HTMLButtonElement)
    const next = {
      ArrowDown: (index + 1) % items.length,
      ArrowUp: (index + items.length - 1) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key]
    if (next !== undefined) {
      event.preventDefault()
      items[next].focus()
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault()
      close()
    }
  }

  return (
    <div
      className="appearance"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <button
        className="icon"
        ref={button}
        type="button"
        title={'Theme · ' + active.label}
        aria-label={'Theme, ' + active.label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setOpen(true)
          }
        }}
      >
        <active.Icon aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" aria-label="Theme" id={menuId} ref={menu} onKeyDown={navigate}>
          {options.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="menuitemradio"
              tabIndex={-1}
              aria-checked={selected === id}
              onClick={() => {
                theme.choose(id)
                close()
              }}
            >
              <Icon aria-hidden="true" />
              {label}
              {selected === id && <Check aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
