import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cx } from '../../../lib/cx'
import styles from './Tabs.module.css'

export type TabItem = {
  id: string
  label: string
  /** Optional number after the label, e.g. course counts, or a short phrase such as "2 left". */
  count?: number | string
  /** `warning`: the count asks for attention. */
  countTone?: 'warning'
  /** What the number counts, for screen readers, e.g. "things left to do". */
  countLabel?: string
  content: ReactNode
}

type TabsProps = {
  /** Describes the group of tabs for screen readers, e.g. "Course sections". */
  label: string
  items: TabItem[]
  variant?: 'underline' | 'pill'
  /** Controlled mode: the selected tab id … */
  value?: string
  /** … and a callback when the user picks another tab. */
  onChange?: (id: string) => void
  defaultValue?: string
  /** For a page that lays out the row and the panel itself (the course workspace). */
  listClassName?: string
  panelClassName?: string
}

/**
 * Accessible tabs (WAI-ARIA tabs pattern): Left/Right arrow keys move between
 * tabs, Home/End jump to the first/last, and only the selected tab is in the
 * Tab-key order.
 */
export function Tabs({ label, items, variant = 'underline', value, onChange, defaultValue, listClassName, panelClassName }: TabsProps) {
  const baseId = useId()
  const [internalValue, setInternalValue] = useState(defaultValue ?? items[0]?.id)
  const selectedId = value ?? internalValue
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const listRef = useRef<HTMLDivElement>(null)

  // Phase 3 (audit E20): mark the edges that hide more tabs, so the row can show a fade there.
  useEffect(() => {
    const list = listRef.current
    if (!list || variant !== 'underline') return
    const update = () => {
      const max = list.scrollWidth - list.clientWidth
      list.dataset.moreLeft = String(max > 1 && list.scrollLeft > 1)
      list.dataset.moreRight = String(max > 1 && list.scrollLeft < max - 1)
    }
    update()
    list.addEventListener('scroll', update, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(list)
    return () => {
      list.removeEventListener('scroll', update)
      observer?.disconnect()
    }
  }, [variant, items.length])

  // The selected tab is always in view, also when the page opens on it.
  useEffect(() => {
    const list = listRef.current
    const tab = tabRefs.current[items.findIndex((item) => item.id === selectedId)]
    if (!list || !tab || list.scrollWidth <= list.clientWidth) return
    list.scrollLeft = tab.offsetLeft - list.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2
  }, [selectedId, items])

  const select = (id: string) => {
    if (value === undefined) setInternalValue(id)
    onChange?.(id)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = items.length - 1
    const next =
      event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : null
    if (next === null) return
    event.preventDefault()
    select(items[next].id)
    tabRefs.current[next]?.focus()
  }

  const selected = items.find((item) => item.id === selectedId) ?? items[0]

  return (
    <div>
      <div ref={listRef} role="tablist" aria-label={label} className={cx(styles.tablist, styles[variant], listClassName)}>
        {items.map((item, index) => {
          const isSelected = item.id === selected?.id
          return (
            <button
              key={item.id}
              ref={(element) => {
                tabRefs.current[index] = element
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${item.id}`}
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel-${item.id}`}
              tabIndex={isSelected ? 0 : -1}
              className={styles.tab}
              onClick={() => select(item.id)}
              onKeyDown={(event) => onKeyDown(event, index)}
            >
              {item.label}{' '}
              {item.count !== undefined ? (
                <span className={styles.count} data-tone={item.countTone}>
                  {item.count}
                  {item.countLabel ? <span className="visually-hidden"> {item.countLabel}</span> : null}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
      {selected ? (
        <div
          role="tabpanel"
          id={`${baseId}-panel-${selected.id}`}
          aria-labelledby={`${baseId}-tab-${selected.id}`}
          tabIndex={0}
          className={cx(styles.panel, panelClassName)}
        >
          {selected.content}
        </div>
      ) : null}
    </div>
  )
}
