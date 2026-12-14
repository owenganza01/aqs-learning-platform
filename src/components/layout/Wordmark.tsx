import { Link } from 'react-router'
import { cx } from '../../lib/cx'
import styles from './Wordmark.module.css'

type WordmarkProps = {
  /** White text for dark backgrounds. The mark keeps its navy and clay on a white tile. */
  light?: boolean
  /** Where clicking the wordmark goes. Default "/". */
  to?: string
}

/**
 * AQS E-Learning lockup (approved Figma redesign, page 01 "Logo/Mark"): a progress ring with a clay
 * tick crossing its gap, then "AQS" over "E-LEARNING". The mark is drawn inline so it needs no request.
 */
export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M32.5757 46.4156C27.4423 48.3795 21.7903 48.522 16.5644 46.8192C11.3385 45.1163 6.8555 41.6714 3.86458 37.0601C0.873669 32.4488 -0.443873 26.9507 0.132179 21.4847C0.70823 16.0186 3.14297 10.9159 7.02944 7.02948C10.9159 3.14301 16.0186 0.708268 21.4846 0.132217C26.9507 -0.443835 32.4488 0.873707 37.0601 3.86462C41.6713 6.85553 45.1163 11.3386 46.8191 16.5644C48.522 21.7903 48.3795 27.4423 46.4156 32.5757L38.346 29.4885C39.6029 26.2031 39.6941 22.5858 38.6042 19.2413C37.5144 15.8967 35.3096 13.0276 32.3584 11.1134C29.4072 9.19919 25.8884 8.35596 22.3902 8.72463C18.8919 9.09331 15.6262 10.6515 13.1388 13.1389C10.6515 15.6262 9.09327 18.8919 8.72459 22.3902C8.35592 25.8885 9.19915 29.4073 11.1133 32.3585C13.0275 35.3097 15.8967 37.5145 19.2412 38.6043C22.5858 39.6941 26.2031 39.6029 29.4885 38.346L32.5757 46.4156Z"
        fill="var(--logo-ring, #1E3A5F)"
      />
      <rect x="33.792" y="27.9881" width="19.872" height="8.208" rx="4.104" transform="rotate(45 33.792 27.9881)" fill="#E8743B" />
    </svg>
  )
}

export function Wordmark({ light = false, to = '/' }: WordmarkProps) {
  return (
    <Link to={to} className={cx(styles.wordmark, light && styles.light)} aria-label="AQS E-Learning home">
      <LogoMark size={32} className={styles.mark} />
      <span className={styles.text} aria-hidden="true">
        <span className={styles.name}>AQS</span>
        <span className={styles.sub}>E-LEARNING</span>
      </span>
    </Link>
  )
}
