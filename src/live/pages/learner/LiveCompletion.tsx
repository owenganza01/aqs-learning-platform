import { Link, useParams } from 'react-router'
import { FocusLayout } from '../../../components/layout/FocusLayout'
import { Button, ButtonLink, Icon, ProgressBar } from '../../../components/ui'
import { certificateWait, isIssued } from '../../certificate-model'
import { CertificateSheet } from '../../components/CertificateSheet/CertificateSheet'
import { lessonKind, formatCompletionDate, lessonHref, orderedLessons, progressOf } from '../../learner-model'
import { AttemptsHelp } from './AttemptsHelp'
import styles from './CourseCompletion.module.css'
import { CourseNotFound } from './CourseNotFound'
import { ActionFeedback, ErrorBanner, LoadingBlock } from '../../components/States'
import { downloadCertificate, myCertificates } from '../../data/certificates'
import { getCourseDetail, myCompletedLessons, myEnrollmentFor } from '../../data/learning'
import { myUsedUpQuizzes } from '../../data/quizzes'
import { useSession } from '../../session-context'
import { useAction, useResource } from '../../useResource'
import { countOf } from '../../../lib/plural'

/*
 * Course completion at /learn/courses/:courseId/complete (D30; Figma page 12, M1). Shown only when the
 * server has recorded the completion: what was finished, what the learner can now do, the certificate, and
 * where to go next. A11 (0026, 23 November 2026) supersedes D30's and P21's certificate exclusion; a course
 * without a certificate shows no certificate wording.
 * A.2: the course title is the one h1 in both states. An unfinished course lists what is left.
 */
export default function LiveCompletion() {
  const { courseId = '' } = useParams()
  const { me, userId } = useSession()
  const data = useResource(
    async () => {
      const [detail, enrollment] = await Promise.all([getCourseDetail(courseId), myEnrollmentFor(userId ?? '', courseId)])
      if (!detail) return null
      // A11: the certificate for this course, if any (none before 0026 is applied, or never issued).
      // A failed lookup never hides the completion itself.
      const certificate =
        enrollment?.status === 'completed'
          ? ((await myCertificates().catch(() => null)) ?? []).find((c) => c.courseId === courseId) ?? null
          : null
      // WP-5: an unfinished course says what is left and leads there.
      const open = enrollment?.status === 'active' && detail.course.status !== 'archived'
      const [done, usedUp] = open
        ? await Promise.all([myCompletedLessons(userId ?? '', [courseId]).catch(() => null), myUsedUpQuizzes(userId ?? '', courseId)])
        : [null, undefined]
      const progress = done ? progressOf(detail.outline, done.get(courseId) ?? new Set(), usedUp) : null
      return {
        title: detail.course.title,
        outcomes: detail.course.outcomes,
        lessons: orderedLessons(detail.outline).length,
        remaining: done ? orderedLessons(detail.outline).filter((l) => !done.get(courseId)?.has(l.id)) : [],
        percent: progress?.percent ?? 0,
        enrollment,
        certificate,
        next: progress?.next ?? null,
        blocked: progress?.blocked ?? null,
        left: progress ? progress.total - progress.done : 0,
      }
    },
    `${courseId}:${userId}`,
  )
  const download = useAction((id: string) => downloadCertificate(id))
  const user = { name: me.state === 'ready' && me.data ? me.data.fullName || me.data.email : '', roleLabel: 'Learner' }

  if (data.state === 'loading' || data.state === 'error') {
    return (
      <main id="main-content" style={{ maxWidth: 800, margin: 'var(--space-32) auto', padding: '0 var(--space-16)' }}>
        {data.state === 'loading' ? <LoadingBlock label="Loading your result" shape="detail" /> : <ErrorBanner error={data.error} onRetry={data.reload} />}
      </main>
    )
  }
  if (!data.data) return <CourseNotFound courseId={courseId} />
  const { title, enrollment, certificate, outcomes, lessons, next, blocked, left, remaining, percent } = data.data

  if (enrollment?.status !== 'completed') {
    return (
      <FocusLayout back={{ label: 'the course', to: `/courses/${courseId}` }} title={title} titleLevel="h2" user={user}>
        <div className={styles.unfinished}>
          <div>
            <h1 className={styles.title}>{title}</h1>
            <p className={styles.meta}>
              This course isn't complete yet.{' '}
              {blocked ? (
                <>
                  You have no attempts left for {blocked.title}. <AttemptsHelp source={enrollment?.source} />
                </>
              ) : next ? (
                `You have ${countOf(left, 'lesson')} left to finish.`
              ) : (
                'Finish every lesson and quiz to complete it.'
              )}
            </p>
          </div>
          {next || blocked ? (
            <>
              <ProgressBar label={`${lessons - left} of ${countOf(lessons, 'lesson')} done`} value={percent} />
              <div className={styles.actions}>
                {next ? (
                  <ButtonLink to={lessonHref(courseId, next.lesson)} iconEnd="arrowRight">
                    Continue with {next.lesson.title}
                  </ButtonLink>
                ) : null}
                <ButtonLink variant="secondary" to={`/courses/${courseId}`}>
                  Back to the course
                </ButtonLink>
              </div>
              <section aria-labelledby="left-heading">
                <h2 className={styles.subheading} id="left-heading">
                  Still to finish
                </h2>
                <ul className={styles.left}>
                  {remaining.map((lesson) => (
                    <li key={lesson.id}>
                      <Link to={lessonHref(courseId, lesson)}>{lesson.title}</Link>
                      <span>
                        {lessonKind(lesson)}
                        {blocked ? ' · No attempts left' : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          ) : (
            <div className={styles.actions}>
              <ButtonLink variant="secondary" to={`/courses/${courseId}`}>
                Back to the course
              </ButtonLink>
            </div>
          )}
        </div>
      </FocusLayout>
    )
  }

  return (
    <FocusLayout back={{ label: 'My courses', to: '/my-courses' }} title={title} titleLevel="h2" user={user}>
      <div className={styles.page}>
        <div className={certificate ? styles.columns : undefined}>
          <section className={styles.done} aria-labelledby="completion-heading">
            <span className={styles.mark} aria-hidden="true">
              <Icon name="check" size={30} />
            </span>
            <div>
              <p className={styles.congratulations}>Congratulations! You completed</p>
              <h1 id="completion-heading" className={styles.title}>
                {title}
              </h1>
              <p className={styles.meta}>
                {enrollment.completedAt ? `Completed ${formatCompletionDate(enrollment.completedAt)}` : 'Completed'} · {countOf(lessons, 'lesson')}
              </p>
            </div>
            {outcomes.length > 0 ? (
              <div>
                <h2 className={styles.subheading}>You can now</h2>
                <ul className={styles.outcomes}>
                  {outcomes.map((outcome) => (
                    <li key={outcome}>
                      <Icon name="check" size={18} strokeWidth={2.5} />
                      {outcome}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          {certificate ? (
            <section className={styles.certificate} aria-labelledby="certificate-heading">
              <h2 className={styles.subheading} id="certificate-heading">
                Your certificate
              </h2>
              {isIssued(certificate.status) ? (
                <>
                  <CertificateSheet certificate={certificate} name={user.name} small />
                  <div className={styles.actions}>
                    <Button iconStart="download" loading={download.busy} onClick={() => void download.run(certificate.id)}>
                      Download certificate
                    </Button>
                    <ButtonLink variant="secondary" to={`/certificates/${certificate.id}`}>
                      View
                    </ButtonLink>
                  </div>
                  <ActionFeedback error={download.error} />
                  <p>Anyone you give its ID to can check that it is genuine.</p>
                </>
              ) : certificate.status === 'failed' ? (
                <p>Your certificate could not be created. Ask your organization admin for help.</p>
              ) : (
                <p>
                  Your certificate is being prepared. {certificateWait(certificate.completedAt)} We'll email it to you, and it will be in{' '}
                  <Link to={`/certificates/${certificate.id}`}>Certificates</Link>.
                </p>
              )}
            </section>
          ) : null}
        </div>

        <nav className={styles.next} aria-label="What next">
          <span>What next?</span>
          <Link to="/learn">Back to dashboard</Link>
          <Link to="/catalog">Find another course</Link>
          <Link to={`/courses/${courseId}`}>Look back at this course</Link>
        </nav>
      </div>
    </FocusLayout>
  )
}
