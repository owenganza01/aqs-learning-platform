import { useId, useState } from 'react'
import { Button } from '../Button/Button'
import { Skeleton } from '../Skeleton/Skeleton'
import { formatValue, type ChartDatum } from './chart-model'
import { donutSlices, donutTotal, slicePath } from './donut-model'
import styles from './DonutChart.module.css'

/*
 * Redesign phase 2 (approved Figma "Data visualisation" board, owner choice 14 December 2026): a donut for
 * parts of one whole, e.g. invitations or organizations by status. The total sits in the centre; the legend
 * prints every count and its percentage, so nothing depends on colour alone. Like BarChart it has a
 * "Show as table" alternative that is always in the page for screen readers. Plain SVG, no chart library.
 */
export type DonutTone = 'success' | 'action' | 'neutral' | 'danger' | 'ink' | 'warning'

export type DonutChartProps = {
  title: string
  description?: string
  /** In legend order. Zero values stay in the legend and the table but draw no slice. */
  data: ChartDatum[]
  /** One tone per datum, in the same order. Defaults cycle through action, neutral, ink. */
  tones?: DonutTone[]
  /** Word under the total in the centre. Default "total". */
  centreLabel?: string
  labelHeading?: string
  valueHeading?: string
  loading?: boolean
  emptyMessage?: string
}

const DEFAULT_TONES: DonutTone[] = ['action', 'neutral', 'ink', 'success', 'warning', 'danger']
const SIZE = 136
const RING = 20

export function DonutChart({
  title,
  description,
  data,
  tones,
  centreLabel = 'total',
  labelHeading = 'Item',
  valueHeading = 'Number',
  loading = false,
  emptyMessage = 'Nothing to show yet.',
}: DonutChartProps) {
  const id = useId()
  const [asTable, setAsTable] = useState(false)
  const total = donutTotal(data)
  const slices = donutSlices(data)
  const toneOf = (label: string) => {
    const i = data.findIndex((d) => d.label === label)
    return (tones ?? DEFAULT_TONES)[i % (tones ?? DEFAULT_TONES).length] ?? 'neutral'
  }
  const titleId = `${id}-title`
  const tableId = `${id}-table`
  const percentOf = (value: number) => (total > 0 ? Math.round((value * 100) / total) : 0)

  return (
    <figure className={styles.chart} aria-labelledby={titleId}>
      <div className={styles.head}>
        <figcaption>
          <span id={titleId} className={styles.title}>
            {title}
          </span>
          {description ? <span className={styles.description}>{description}</span> : null}
        </figcaption>
        {!loading && total > 0 ? (
          <Button variant="text" size="sm" aria-controls={tableId} aria-expanded={asTable} onClick={() => setAsTable((v) => !v)}>
            {asTable ? 'Show as chart' : 'Show as table'}
          </Button>
        ) : null}
      </div>

      {loading ? (
        <div role="status" aria-label={`Loading ${title}`} className={styles.loading}>
          <Skeleton shape="circle" width={SIZE} height={SIZE} />
          <div className={styles.loadingRows}>
            {data.map((d) => (
              <Skeleton key={d.label} height={16} />
            ))}
          </div>
        </div>
      ) : total <= 0 ? (
        <p className={styles.empty}>{emptyMessage}</p>
      ) : (
        <>
          {asTable ? null : (
            <div className={styles.body} data-chart-donut>
              <div className={styles.ring}>
                <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true" focusable="false">
                  <circle cx={SIZE / 2} cy={SIZE / 2} r={SIZE / 2 - RING / 2} className={styles.track} strokeWidth={RING} fill="none" />
                  {slices.map((s) => (
                    <path key={s.label} d={slicePath(SIZE / 2, SIZE / 2, RING, s.start, s.end)} className={styles[`tone-${toneOf(s.label)}`]} data-chart-slice />
                  ))}
                </svg>
                <span className={styles.centre} aria-hidden="true">
                  <span className={styles.total}>{formatValue(total)}</span>
                  <span className={styles.centreLabel}>{centreLabel}</span>
                </span>
              </div>
              <ul className={styles.legend} aria-hidden="true">
                {data.map((d) => (
                  <li key={d.label} className={styles.legendRow}>
                    <span className={`${styles.swatch} ${styles[`tone-${toneOf(d.label)}`]}`} />
                    <span className={styles.legendLabel}>{d.label}</span>
                    <span className={styles.legendValue}>{formatValue(d.value)}</span>
                    <span className={styles.legendPercent}>{percentOf(d.value)}%</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div id={tableId} className={asTable ? undefined : 'visually-hidden'}>
            <table className={styles.table}>
              <caption className="visually-hidden">{title}</caption>
              <thead>
                <tr>
                  <th scope="col">{labelHeading}</th>
                  <th scope="col">{valueHeading}</th>
                  <th scope="col">Share</th>
                </tr>
              </thead>
              <tbody>
                {data.map((d) => (
                  <tr key={d.label}>
                    <th scope="row">{d.label}</th>
                    <td>{formatValue(d.value)}</td>
                    <td>{percentOf(d.value)}%</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total</th>
                  <td>{formatValue(total)}</td>
                  <td>100%</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </figure>
  )
}
