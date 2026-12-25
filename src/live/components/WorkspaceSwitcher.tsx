import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Icon } from '../../components/ui'
import type { Workspace } from '../session-context'
import styles from './WorkspaceSwitcher.module.css'

/**
 * Lets a person with several workspaces (organizations, roles, the platform console, their
 * own learning) move between them. Navigation only: each workspace checks access itself.
 */
export function WorkspaceSwitcher({
  workspaces,
  currentTo,
  identity,
}: {
  workspaces: Workspace[]
  currentTo: string
  /** The open workspace's tile and name, shown on the button. */
  identity: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (workspaces.length < 2) return <>{identity}</>
  const current = workspaces.find((workspace) => workspace.to === currentTo)

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.button}
        // The accessible name contains the visible workspace name (WCAG 2.5.3) and says what the button does.
        aria-label={current ? `Switch workspace, current: ${current.label}` : 'Switch workspace'}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
      >
        {identity}
        <Icon name="chevronDown" size={16} />
      </button>
      {open ? (
        <ul id={menuId} className={styles.menu} aria-label="Workspaces">
          {workspaces.map((workspace) => (
            <li key={workspace.to}>
              <Link
                to={workspace.to}
                className={styles.item}
                aria-current={workspace.to === currentTo ? 'true' : undefined}
                onClick={() => setOpen(false)}
              >
                <WorkspaceName label={workspace.label} />
                {workspace.to === currentTo ? <Icon name="check" size={16} className={styles.current} /> : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

/** "Acme Ltd · Organization workspace" on two lines; read out as it is written. */
function WorkspaceName({ label }: { label: string }) {
  const [name, kind] = label.split(' · ')
  return (
    <span className={styles.name}>
      <span>{name}</span>
      {kind ? (
        <>
          <span className="visually-hidden"> · </span>
          <span className={styles.kind}>{kind}</span>
        </>
      ) : null}
    </span>
  )
}
