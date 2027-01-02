import { LogoMark } from '../../../components/layout/Wordmark'
import { cx } from '../../../lib/cx'
import type { MyCertificate } from '../../data/certificates'
import { formatCompletionDate } from '../../learner-model'
import styles from './CertificateSheet.module.css'

/*
 * What a certificate says, drawn here from the same record. The certificate itself is the file the
 * organization's design produces, which Download opens. The small one is a picture beside words that say
 * the same, so screen readers skip it. `name` is drawn only while the stored name is unknown (before 0053).
 */
export function CertificateSheet({ certificate: c, name, small = false }: { certificate: MyCertificate; name: string; small?: boolean }) {
  const drawn = c.participantName ?? name
  if (small) {
    return (
      <div className={cx(styles.sheet, styles.small)} aria-hidden="true">
        <LogoMark size={20} />
        <p className={styles.kicker}>Certificate of completion</p>
        <p className={styles.name}>{drawn}</p>
        <p className={styles.course}>{c.courseTitle}</p>
      </div>
    )
  }
  return (
    <section className={styles.sheet} aria-label="Certificate summary">
      <span className={styles.brand}>
        <LogoMark size={24} /> AQS E-Learning
      </span>
      <p className={styles.kicker}>Certificate of completion</p>
      <p className={styles.name}>{drawn}</p>
      <p className={styles.line}>has successfully completed</p>
      <p className={styles.course}>{c.courseTitle}</p>
      <p className={styles.line}>
        {c.organizationName} · {formatCompletionDate(c.completedAt)}
      </p>
      <span className={styles.ticks} aria-hidden="true" />
      <p className={styles.code}>Certificate ID {c.code}</p>
    </section>
  )
}
