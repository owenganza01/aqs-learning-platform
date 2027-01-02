import { ButtonLink, Card, SpotIllustration } from '../../../components/ui'
import { useAuth } from '../../../lib/auth-context'
import { NotFound } from '../../../pages/NotFound'
import styles from '../../../pages/StatusPage.module.css'
import { LoadingBlock } from '../../components/States'
import { myEnrolledCourseTitles } from '../../data/learning'
import { useInFrame } from '../../frame/frame-context'
import { WHY_NOT_AVAILABLE } from '../../learner-model'
import { useResource } from '../../useResource'

/**
 * Issue 95: the address of a course that can't be read. Someone enrolled in it learns that it is not available right
 * now, by its title only (D51). Anyone else gets the usual page, after the same one request whether the course exists
 * or not, so nothing tells them which.
 */
export function CourseNotFound({ courseId }: { courseId: string }) {
  const { session } = useAuth()
  return session ? <OwnCourse courseId={courseId} userId={session.user.id} /> : <NotFound />
}

function OwnCourse({ courseId, userId }: { courseId: string; userId: string }) {
  const Root = useInFrame() ? 'div' : 'main'
  const titles = useResource(myEnrolledCourseTitles, `titles:${userId}`)
  if (titles.state === 'loading') {
    return (
      <Root style={{ maxWidth: 800, margin: 'var(--space-32) auto', padding: '0 var(--space-16)' }}>
        <LoadingBlock label="Loading course" shape="detail" />
      </Root>
    )
  }
  const own = titles.state === 'ready' ? titles.data.get(courseId) : undefined
  if (!own) return <NotFound />
  return (
    <Root className={styles.page}>
      <Card padding="lg" className={styles.card}>
        <SpotIllustration name="access-denied" className={styles.illustration} />
        <p className="eyebrow">Course not available</p>
        <h1 className={styles.title}>This course isn't available right now</h1>
        <p style={{ fontWeight: 'var(--weight-semibold)', overflowWrap: 'anywhere' }}>{own.title}</p>
        <p className="text-muted">{WHY_NOT_AVAILABLE}</p>
        <p className="text-muted">Ask your organization administrator, or contact AQS, if you think this is a mistake.</p>
        <div className={styles.actions}>
          <ButtonLink to="/learn" variant="neutral">
            Home
          </ButtonLink>
          <ButtonLink to="/my-courses" variant="neutral">
            My courses
          </ButtonLink>
        </div>
      </Card>
    </Root>
  )
}
