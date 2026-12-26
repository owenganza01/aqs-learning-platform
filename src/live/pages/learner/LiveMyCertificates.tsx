import { Link, useParams } from 'react-router'
import { LogoMark } from '../../../components/layout/Wordmark'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Badge, Banner, Button, ButtonLink, Card, EmptyState } from '../../../components/ui'
import { certificateStatus, isIssued } from '../../certificate-model'
import { LiveShell } from '../../components/LiveShell'
import { ActionFeedback, Loaded } from '../../components/States'
import { downloadCertificate, myCertificates, type MyCertificate } from '../../data/certificates'
import { formatCompletionDate } from '../../learner-model'
import { learnerShell } from '../../navigation'
import { useSession } from '../../session-context'
import type { AppError } from '../../api'
import { useAction, useResource } from '../../useResource'
import styles from '../manage/Certificates.module.css'
import detail from './CertificateDetail.module.css'

/*
 * The learner's certificates at /certificates, and one certificate at /certificates/:certificateId
 * (the link in the certificate_issued email: SITE_URL + /certificates/<id>, never a signed URL).
 * Own certificates only (public.my_certificates); downloads are 15-minute signed URLs from the
 * certificate-url Edge Function after the database checks the person (0026, A11).
 */
export default function LiveMyCertificates() {
  const { certificateId } = useParams()
  const data = useResource(() => myCertificates(), 'mine', { keepAs: 'my-certificates' })
  const download = useAction((id: string) => downloadCertificate(id))

  if (certificateId) {
    return (
      <LiveShell shell={learnerShell()}>
        <Loaded resource={data} label="Loading your certificate" loading="detail">
          {(list) => {
            const found = list?.find((c) => c.id === certificateId)
            if (list === null || !found) {
              return (
                <>
                  <PageHeader title="Certificates" description="Certificates you earned by completing courses." />
                  {list === null ? (
                    <Banner tone="info">Certificates are not available yet.</Banner>
                  ) : (
                    <EmptyState
                      headingLevel="h2"
                      title="We could not find that certificate"
                      description="It may belong to another account. Sign in with the account you used for the course."
                      action={<ButtonLink to="/certificates" variant="secondary">All certificates</ButtonLink>}
                    />
                  )}
                </>
              )
            }
            return <CertificateDetail c={found} busy={download.busy} error={download.error} onDownload={() => void download.run(found.id)} />
          }}
        </Loaded>
      </LiveShell>
    )
  }

  return (
    <LiveShell shell={learnerShell()}>
      <PageHeader title="Certificates" description="Certificates you earned by completing courses." />
      <Loaded resource={data} label="Loading your certificates" loading="cards">
        {(list) => {
          if (list === null) return <Banner tone="info">Certificates are not available yet.</Banner>
          const shown = certificateId ? list.filter((c) => c.id === certificateId) : list
          if (certificateId && shown.length === 0) {
            return (
              <EmptyState
                headingLevel="h2"
                title="We could not find that certificate"
                description="It may belong to another account. Sign in with the account you used for the course."
                action={<ButtonLink to="/certificates" variant="secondary">All certificates</ButtonLink>}
              />
            )
          }
          if (shown.length === 0) {
            return <EmptyState headingLevel="h2" illustration="certificate" title="No certificates yet" description="When you complete a course whose organization issues certificates, your certificate appears here and is emailed to you." />
          }
          return (
            <>
              <ul className={styles.list} aria-label="Your certificates">
                {shown.map((c) => (
                  <CertificateItem key={c.id} c={c} busy={download.busy} onDownload={() => void download.run(c.id)} />
                ))}
              </ul>
              <ActionFeedback error={download.error} />
              {certificateId ? (
                <ButtonLink to="/certificates" variant="text">
                  All certificates
                </ButtonLink>
              ) : null}
            </>
          )
        }}
      </Loaded>
      <p className={styles.muted} style={{ marginTop: 'var(--space-24)' }}>
        Been shown a certificate? <Link to="/verify-certificate">Check a certificate</Link>
      </p>
    </LiveShell>
  )
}

function CertificateItem({ c, onDownload, busy }: { c: MyCertificate; onDownload: () => void; busy: boolean }) {
  const status = certificateStatus(c.status)
  return (
    <li>
      <Card padding="lg">
        <div className={styles.item}>
          <div>
            <h2 className={styles.itemTitle}>{c.courseTitle}</h2>
            <p className={styles.meta}>
              {c.organizationName} · completed {formatCompletionDate(c.completedAt)}
            </p>
            <p className={styles.meta}>
              Certificate ID <span className={styles.code}>{c.code}</span>
            </p>
          </div>
          <div className={styles.actions}>
            <Badge tone={status.tone}>{status.label}</Badge>
            {isIssued(c.status) ? (
              <Button iconStart="download" loading={busy} onClick={onDownload} aria-label={`Download certificate for ${c.courseTitle}`}>
                Download
              </Button>
            ) : c.status === 'failed' ? (
              <span className={styles.muted}>Ask your organization admin for help.</span>
            ) : (
              <span className={styles.muted}>We'll email you when it's ready.</span>
            )}
          </div>
        </div>
      </Card>
    </li>
  )
}

/**
 * One certificate (redesign phase 2, Figma "Certificate detail"): the course as the title, a summary of
 * what the certificate says, and how others can check it. The summary is drawn here from the same record;
 * the certificate itself is the file the organization's template produces, which Download opens.
 */
function CertificateDetail({ c, onDownload, busy, error }: { c: MyCertificate; onDownload: () => void; busy: boolean; error: AppError | null }) {
  const { me } = useSession()
  const name = me.state === 'ready' && me.data ? me.data.fullName || me.data.email : ''
  const status = certificateStatus(c.status)
  const issued = isIssued(c.status)
  return (
    <>
      <Link to="/certificates" className={detail.back}>
        ← All certificates
      </Link>
      <PageHeader
        title={c.courseTitle}
        description={`Completed ${formatCompletionDate(c.completedAt)} with ${c.organizationName}.`}
        actions={
          issued ? (
            <Button iconStart="download" loading={busy} onClick={onDownload} aria-label={`Download certificate for ${c.courseTitle}`}>
              Download
            </Button>
          ) : null
        }
      />
      <ActionFeedback error={error} />
      {!issued ? (
        <Banner tone={c.status === 'failed' ? 'warning' : 'info'}>
          {c.status === 'failed' ? 'Ask your organization admin for help.' : "Your certificate is being prepared. We'll email you when it's ready."}
        </Banner>
      ) : null}
      <section className={detail.sheet} aria-label="Certificate summary">
        <span className={detail.brand}>
          <LogoMark size={24} /> AQS E-Learning
        </span>
        <p className={detail.kicker}>Certificate of completion</p>
        <p className={detail.name}>{name}</p>
        <p className={detail.line}>has successfully completed</p>
        <p className={detail.course}>{c.courseTitle}</p>
        <p className={detail.line}>
          {c.organizationName} · {formatCompletionDate(c.completedAt)}
        </p>
        <span className={detail.ticks} aria-hidden="true" />
        <p className={detail.code}>Certificate ID {c.code}</p>
      </section>
      <Card padding="lg">
        <h2 className={detail.h2}>How others can check it</h2>
        <p className={detail.text}>
          Anyone can confirm this certificate on the AQS <Link to="/verify-certificate">Check a certificate</Link> page using its ID. They see the
          name, the course, the date and the issuer, and nothing else.
        </p>
        <dl className={detail.facts}>
          <div>
            <dt>Certificate ID</dt>
            <dd className={detail.mono}>{c.code}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              <Badge tone={status.tone}>{status.label}</Badge>
            </dd>
          </div>
        </dl>
      </Card>
    </>
  )
}
