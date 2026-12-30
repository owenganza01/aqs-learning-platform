import { Link, useParams } from 'react-router'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Badge, Banner, Button, ButtonLink, EmptyState } from '../../../components/ui'
import { certificateStatus, certificateWait, isIssued } from '../../certificate-model'
import { CertificateSheet } from '../../components/CertificateSheet/CertificateSheet'
import { CopyButton } from '../../components/CopyButton'
import { LiveShell } from '../../components/LiveShell'
import { ActionFeedback, Loaded } from '../../components/States'
import { downloadCertificate, myCertificates, type MyCertificate } from '../../data/certificates'
import { formatCompletionDate } from '../../learner-model'
import { learnerShell } from '../../navigation'
import { useSession } from '../../session-context'
import type { AppError } from '../../api'
import { useAction, useResource } from '../../useResource'
import styles from './MyCertificates.module.css'

/*
 * The learner's certificates at /certificates (Figma page 12, M2 and M3), and one certificate at /certificates/:certificateId
 * (the link in the certificate_issued email: SITE_URL + /certificates/<id>, never a signed URL).
 * Own certificates only (public.my_certificates); downloads are 15-minute signed URLs from the
 * certificate-url Edge Function after the database checks the person (0026, A11).
 */
export default function LiveMyCertificates() {
  const { certificateId } = useParams()
  const { me } = useSession()
  const data = useResource(() => myCertificates(), 'mine', { keepAs: 'my-certificates' })
  const download = useAction((id: string) => downloadCertificate(id))
  const name = me.state === 'ready' && me.data ? me.data.fullName || me.data.email : ''
  const title = <PageHeader title="Certificates" description="Certificates you earned by completing courses." />
  const unavailable = <Banner tone="info">Certificates are not available yet.</Banner>

  if (certificateId) {
    return (
      <LiveShell shell={learnerShell()}>
        <Loaded resource={data} label="Loading your certificate" loading="detail">
          {(list) => {
            const found = list?.find((c) => c.id === certificateId)
            if (found) return <CertificateDetail c={found} name={name} busy={download.busy} error={download.error} onDownload={() => void download.run(found.id)} />
            return (
              <>
                {title}
                {list === null ? (
                  unavailable
                ) : (
                  <EmptyState
                    headingLevel="h2"
                    title="We could not find that certificate"
                    description="It may belong to another account. Sign in with the account you used for the course."
                    action={
                      <ButtonLink to="/certificates" variant="secondary">
                        All certificates
                      </ButtonLink>
                    }
                  />
                )}
              </>
            )
          }}
        </Loaded>
      </LiveShell>
    )
  }

  return (
    <LiveShell shell={learnerShell()}>
      {title}
      <Loaded resource={data} label="Loading your certificates" loading="cards">
        {(list) =>
          list === null ? (
            unavailable
          ) : list.length === 0 ? (
            <EmptyState
              headingLevel="h2"
              illustration="certificate"
              title="No certificates yet"
              description="When you complete a course whose organization issues certificates, your certificate appears here and is emailed to you."
              action={
                <ButtonLink to="/my-courses" variant="secondary">
                  Go to my courses
                </ButtonLink>
              }
            />
          ) : (
            <>
              <ActionFeedback error={download.error} />
              <ul className={styles.list} aria-label="Your certificates">
                {list.map((c) => (
                  <CertificateRow key={c.id} c={c} name={name} busy={download.busy} onDownload={() => void download.run(c.id)} />
                ))}
              </ul>
            </>
          )
        }
      </Loaded>
      <p className={styles.check}>
        Been shown a certificate? <Link to="/verify-certificate">Check a certificate</Link>
      </p>
    </LiveShell>
  )
}

/** What the learner can expect while there is no file to download. */
function waitingText(c: MyCertificate): string {
  return c.status === 'failed' ? 'Ask your organization admin for help.' : `${certificateWait(c.completedAt)} We'll email you when you can download it.`
}

function CertificateRow({ c, name, onDownload, busy }: { c: MyCertificate; name: string; onDownload: () => void; busy: boolean }) {
  const status = certificateStatus(c.status)
  const issued = isIssued(c.status)
  return (
    <li className={styles.row}>
      <div className={styles.thumb}>
        <CertificateSheet certificate={c} name={name} small />
      </div>
      <div className={styles.rowText}>
        <h2 className={styles.rowTitle}>
          <Link to={`/certificates/${c.id}`}>{c.courseTitle}</Link>
        </h2>
        <p>
          {c.organizationName} · Completed {formatCompletionDate(c.completedAt)}
        </p>
        <p>
          ID <span className={styles.mono}>{c.code}</span>
        </p>
        {issued ? null : (
          <p className={styles.waiting}>
            <Badge tone={status.tone}>{status.label}</Badge> {waitingText(c)}
          </p>
        )}
      </div>
      {issued ? (
        <Button variant="secondary" iconStart="download" loading={busy} onClick={onDownload} aria-label={`Download certificate for ${c.courseTitle}`}>
          Download
        </Button>
      ) : null}
    </li>
  )
}

function CertificateDetail({ c, name, onDownload, busy, error }: { c: MyCertificate; name: string; onDownload: () => void; busy: boolean; error: AppError | null }) {
  const issued = isIssued(c.status)
  const link = `${window.location.origin}/verify-certificate?code=${encodeURIComponent(c.code)}`
  return (
    <>
      <PageHeader title={c.courseTitle} description={`Completed ${formatCompletionDate(c.completedAt)} with ${c.organizationName}.`} />
      <div className={styles.columns}>
        <CertificateSheet certificate={c} name={name} />
        <div className={styles.side}>
          {issued ? (
            <Button fullWidth iconStart="download" loading={busy} onClick={onDownload} aria-label={`Download certificate for ${c.courseTitle}`}>
              Download
            </Button>
          ) : (
            <Banner tone={c.status === 'failed' ? 'warning' : 'info'}>
              {c.status === 'failed' ? `Your certificate could not be created. ${waitingText(c)}` : `Your certificate is being prepared. ${waitingText(c)}`}
            </Banner>
          )}
          <ActionFeedback error={error} />
          <section className={styles.card} aria-labelledby="check-heading">
            <h2 className={styles.cardTitle} id="check-heading">
              Let someone check it
            </h2>
            {issued ? (
              <>
                <p>
                  Send the link, or give them the ID to enter on the <Link to="/verify-certificate">Check a certificate</Link> page. They see your name, the
                  course, who issued it and the date, and nothing else.
                </p>
                <p className={styles.id}>
                  Certificate ID <span className={styles.mono}>{c.code}</span>
                </p>
                <div className={styles.buttons}>
                  <CopyButton text={link} variant="secondary">
                    Copy link
                  </CopyButton>
                  <CopyButton text={c.code} variant="secondary">
                    Copy ID
                  </CopyButton>
                </div>
              </>
            ) : (
              <p>Once the certificate is ready, you can send a link that shows it is genuine.</p>
            )}
          </section>
          <Link to="/certificates" className={styles.all}>
            All certificates
          </Link>
        </div>
      </div>
    </>
  )
}
