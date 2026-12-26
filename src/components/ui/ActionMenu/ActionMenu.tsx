import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { cx } from '../../../lib/cx'
import { Icon } from '../Icon/Icon'
import styles from './ActionMenu.module.css'

export type MenuAction = {
  label: string
  onSelect: () => void
  /** Not possible now. It stays in the menu, so people learn it exists, with the reason beside it. */
  disabled?: boolean
  reason?: string
  tone?: 'danger'
}

/*
 * The actions of one row behind one "more" button (WAI-ARIA menu button). Arrow keys, Home, End and the first
 * letter move between the actions; Escape and Tab close it; focus returns to the button before the action runs,
 * so a dialog it opens gives focus back to the same place. The list is drawn in the browser's top layer, so
 * the scrolling column around the row cannot cut it off.
 */
export function ActionMenu({ label, items, id, className }: { /** Names the button, e.g. "Actions for Lesson 1". */ label: string; items: MenuAction[]; id?: string; className?: string }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const start = useRef<'first' | 'last'>('first')
  const menuId = useId()

  const close = (returnFocus: boolean) => {
    setOpen(false)
    if (returnFocus) button.current?.focus()
  }

  useLayoutEffect(() => {
    const menu = list.current
    const anchor = button.current
    if (!open || !menu || !anchor) return
    menu.showPopover?.()
    const at = anchor.getBoundingClientRect()
    const below = window.innerHeight - at.bottom
    const top = below < menu.offsetHeight + 12 && at.top > below ? at.top - menu.offsetHeight - 4 : at.bottom + 4
    menu.style.top = `${Math.max(8, top)}px`
    menu.style.left = `${Math.min(Math.max(8, at.right - menu.offsetWidth), window.innerWidth - menu.offsetWidth - 8)}px`
    const options = menu.querySelectorAll<HTMLElement>('[role="menuitem"]')
    options[start.current === 'last' ? options.length - 1 : 0]?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!list.current?.contains(target) && !button.current?.contains(target)) setOpen(false)
    }
    // The list keeps its place on the screen, so it closes when its button moves away from it. The scroll that brought
    // the button into view can still report itself after the press (on a phone): the button hasn't moved then.
    const place = button.current?.getBoundingClientRect()
    const moved = () => {
      const now = button.current?.getBoundingClientRect()
      if (!place || !now || Math.abs(now.top - place.top) > 1 || Math.abs(now.left - place.left) > 1) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('scroll', moved, true)
    window.addEventListener('resize', moved)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('scroll', moved, true)
      window.removeEventListener('resize', moved)
    }
  }, [open])

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const options = [...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const at = options.indexOf(document.activeElement as HTMLElement)
    const go = (index: number) => {
      event.preventDefault()
      options[(index + options.length) % options.length]?.focus()
    }
    if (event.key === 'ArrowDown') go(at + 1)
    else if (event.key === 'ArrowUp') go(at - 1)
    else if (event.key === 'Home') go(0)
    else if (event.key === 'End') go(options.length - 1)
    else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
    } else if (event.key === 'Tab') close(true)
    else if (event.key.length === 1 && event.key !== ' ') {
      const next = [...options.slice(at + 1), ...options].find((o) => o.textContent?.trim().toLowerCase().startsWith(event.key.toLowerCase()))
      next?.focus()
    }
  }

  return (
    <span data-menu className={cx(styles.root, className)}>
      <button
        ref={button}
        id={id}
        type="button"
        className={styles.button}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          start.current = 'first'
          setOpen((now) => !now)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
          start.current = event.key === 'ArrowUp' ? 'last' : 'first'
          setOpen(true)
        }}
      >
        <Icon name="more" size={18} label={label} />
      </button>
      {open ? (
        <div ref={list} id={menuId} role="menu" aria-label={label} popover="manual" className={styles.menu} onKeyDown={onMenuKey}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={cx(styles.item, item.tone === 'danger' && styles.danger)}
              aria-disabled={item.disabled || undefined}
              onClick={() => {
                if (item.disabled) return
                close(true)
                item.onSelect()
              }}
            >
              {item.label}
              {item.disabled && item.reason ? <span className={styles.reason}>{item.reason}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </span>
  )
}
