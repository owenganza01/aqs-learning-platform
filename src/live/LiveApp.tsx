import { Suspense, useEffect, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router'
import { useAuth } from '../lib/auth-context'
import { AuthErrorRedirect } from './AuthErrorRedirect'
import { LandingPage } from '../pages/LandingPage'
import { NotFound } from '../pages/NotFound'
import { LoadingBlock } from './components/States'
import { HomeRedirect, RequireOrgRole, RequirePlatformAdmin, RequireSignedIn } from './guards'
import { useInFrame } from './frame/frame-context'
import { WorkspaceFrame } from './frame/WorkspaceFrame'
import { lazyPage, page, pageKey, preloadPage } from './page-code'
import { useSession } from './session-context'
import { SessionProvider } from './SessionProvider'
import { ConnectionProvider } from './components/Connection'
import { LiveAccessDenied, LiveSignInRequired } from './pages/LiveNotices'
import { DocumentTitle } from './components/DocumentTitle'
import { PageErrorBoundary } from './components/PageErrorBoundary'

/*
 * Routes of the live application (Supabase configured). Paths match the approved previews so
 * the design references map one to one. Guards shape what is shown; the database enforces
 * access on every request (D21).
 */

const LiveSignInPage = lazyPage(() => import('./pages/LiveSignInPage'))
const LiveSignUpPage = lazyPage(() => import('./pages/LiveSignUpPage'))
const AuthCallbackPage = lazyPage(() => import('./pages/AuthCallbackPage'))
const LiveForgotPasswordPage = lazyPage(() => import('./pages/LiveForgotPasswordPage'))
const LiveResetPasswordPage = lazyPage(() => import('./pages/LiveResetPasswordPage'))
const LiveInvitePage = lazyPage(() => import('./pages/LiveInvitePage'))
const LiveLearnerDashboard = page(['/learn'], () => import('./pages/learner/LiveLearnerDashboard'))
const LiveCatalog = page(['/catalog'], () => import('./pages/learner/LiveCatalog'))
const LiveCourseDetail = page(['/courses/:courseId'], () => import('./pages/learner/LiveCourseDetail'))
const LiveMyCourses = page(['/my-courses'], () => import('./pages/learner/LiveMyCourses'))
const LiveLessonPage = page(['/learn/courses/:courseId/lessons/:lessonId'], () => import('./pages/learner/LiveLessonPage'))
const LiveQuizPage = page(['/learn/courses/:courseId/quizzes/:quizId'], () => import('./pages/learner/LiveQuizPage'))
const LiveCompletion = page(['/learn/courses/:courseId/complete'], () => import('./pages/learner/LiveCompletion'))
const LiveProfile = page(['/profile'], () => import('./pages/learner/LiveProfile'))
// A11 (0026, 23 November 2026): certificates for learners and Organization Admins, and the public check.
const LiveMyCertificates = page(['/certificates', '/certificates/:certificateId'], () => import('./pages/learner/LiveMyCertificates'))
const LiveOrgCertificates = page(['/o/:orgSlug/manage/certificates', '/o/:orgSlug/manage/certificates/:designId'], () => import('./pages/manage/certificates/LiveOrgCertificates'))
const LiveVerifyCertificatePage = lazyPage(() => import('./pages/LiveVerifyCertificatePage'))
const LiveInstructorDashboard = page(['/o/:orgSlug/teach'], () => import('./pages/teach/LiveInstructorDashboard'))
const LiveInstructorCourses = page(['/o/:orgSlug/teach/courses'], () => import('./pages/teach/LiveInstructorCourses'))
const LiveCourseEditor = page(['/o/:orgSlug/teach/courses/:courseId', '/admin/courses/:courseId'], () => import('./pages/teach/LiveCourseEditor'))
const LiveQuizBuilder = page(['/o/:orgSlug/teach/courses/:courseId/quizzes/:quizId', '/admin/courses/:courseId/quizzes/:quizId'], () => import('./pages/teach/LiveQuizBuilder'))
const LiveTeachLearners = page(['/o/:orgSlug/teach/learners'], () => import('./pages/teach/learners/LiveTeachLearners'))
const LiveOrgAdminDashboard = page(['/o/:orgSlug/manage'], () => import('./pages/manage/LiveOrgAdminDashboard'))
const LiveOrgPeople = page(['/o/:orgSlug/manage/members'], () => import('./pages/manage/people/LiveOrgPeople'))
const LiveOrgSettings = page(['/o/:orgSlug/manage/settings'], () => import('./pages/manage/LiveOrgSettings'))
const LivePlatformOrganizations = page(['/admin/organizations'], () => import('./pages/admin/LivePlatformOrganizations'))
const LivePlatformOverview = page(['/admin'], () => import('./pages/admin/LivePlatformOrganizations').then((m) => ({ default: m.LivePlatformOverview })))
const LiveOrganizationCreate = page(['/admin/organizations/new'], () => import('./pages/admin/LivePlatformOrganizations').then((m) => ({ default: m.LiveOrganizationCreate })))
const LivePlatformReports = page(['/admin/reports'], () => import('./pages/admin/LivePlatformOrganizations').then((m) => ({ default: m.LivePlatformReports })))
const LivePlatformOrganizationDetail = page(['/admin/organizations/:orgId', '/admin/organizations/:orgId/review'], () => import('./pages/admin/organization/LivePlatformOrganizationDetail'))
const LivePlatformCourses = page(['/admin/courses'], () => import('./pages/admin/LivePlatformCourses'))
const LivePlatformUsers = page(['/admin/users'], () => import('./pages/admin/LivePlatformUsers'))
const LiveVideoReviews = page(['/admin/video-reviews'], () => import('./pages/admin/LiveVideoReviews'))
const LiveVideoStorage = page(['/admin/youtube'], () => import('./pages/admin/LiveVideoStorage'))
const LiveLessonPreview = page(['/o/:orgSlug/teach/courses/:courseId/preview', '/o/:orgSlug/teach/courses/:courseId/preview/:lessonId', '/admin/courses/:courseId/preview', '/admin/courses/:courseId/preview/:lessonId'], () => import('./pages/teach/LiveLessonPreview'))
const LiveVideoReviewDetail = page(['/admin/video-reviews/:submissionId'], () => import('./pages/admin/video-review/LiveVideoReviewDetail'))
// WP3 and WP2 (10 November 2026): workspace requests, their review, and the Get Started chooser.
const LiveOrganizationRequests = page(['/admin/requests'], () => import('./pages/admin/LiveOrganizationRequests'))
const LiveOrganizationRequestDetail = page(['/admin/requests/:requestId'], () => import('./pages/admin/request/LiveOrganizationRequestDetail'))
const GetStartedPage = lazyPage(() => import('../pages/GetStartedPage'))
const LiveRequestWorkspacePage = lazyPage(() => import('./pages/LiveRequestWorkspacePage'))
// About AQS and Contact (Concept C, approved 10 November 2026): registered only in development builds
// (marked placeholders) until the owner approves their content (content/public-site.ts).
// The condition must be a build-time constant so production builds leave the pages out entirely
// (`npm run check:build` fails otherwise). When the owner approves the content, set
// ABOUT_AND_CONTACT_APPROVED in content/public-site.ts and change `import.meta.env.DEV` here to `true`.
// Terms of Use, Privacy Policy and Cookie Policy (tasks 5-3 and 5-5, 15 November 2026): the owner's
// documents, word for word. Their content is provisional until the owner replaces it (content/legal).
const LegalPage = lazyPage(() => import('../pages/legal/LegalPage'))
const HelpPage = lazyPage(() => import('../pages/HelpPage'))
const AboutPage = lazyPage(() => import('../pages/AboutPage'))
const ContactPage = lazyPage(() => import('../pages/ContactPage'))

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i

/** True when an id in the address cannot be one: the page does not exist, and the database is not asked about it. */
function useBadId(pathname: string): boolean {
  const { courseId, orgId, requestId, submissionId, lessonId, quizId } = useParams()
  const ids = [courseId, orgId, requestId, submissionId]
  if (pathname.startsWith('/learn/')) ids.push(lessonId, quizId)
  return ids.some((id) => id !== undefined && !UUID.test(id))
}

/**
 * `whenKnown`: the page is for visitors and for signed-in people, and looks different for each. It waits until it is
 * known who is here (a sign-in may first have to be renewed), so nobody sees the other version for a moment and the
 * page is built, and its data asked for, once.
 */
function Page({ children, whenKnown = false }: { children: ReactNode; whenKnown?: boolean }) {
  // Phase 3 (audit E13): a page whose code fails to load shows a reload message, not a blank screen.
  // Keyed by page: the router changes pages in a transition, which would otherwise keep the old page on screen, with
  // no sign that the click worked, until the next page's code arrives. A new key shows the placeholder at once.
  const { pathname } = useLocation()
  const key = pageKey(pathname)
  const badId = useBadId(pathname)
  const inFrame = useInFrame()
  const auth = useAuth()
  const { me } = useSession()
  const waiting = whenKnown && (auth.loading || (auth.session !== null && me.state === 'loading'))
  // The page's code need not wait for that.
  useEffect(() => {
    if (waiting) void preloadPage(pathname)
  }, [waiting, pathname])
  const loading = <LoadingBlock label="Loading page" rows={3} />
  const placeholder = inFrame ? (
    loading
  ) : (
    <main id="main-content" style={{ maxWidth: 960, margin: '0 auto', padding: 'var(--space-48) var(--space-16)' }}>
      {loading}
    </main>
  )
  return (
    <PageErrorBoundary key={key} inFrame={inFrame}>
      <Suspense fallback={placeholder}>{waiting ? placeholder : badId ? <NotFound /> : children}</Suspense>
    </PageErrorBoundary>
  )
}

export function LiveApp({ extraRoutes }: { extraRoutes?: ReactNode }) {
  return (
    <SessionProvider>
      <ConnectionProvider>
      <AuthErrorRedirect />
      <DocumentTitle />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/sign-in" element={<Page><LiveSignInPage /></Page>} />
        <Route path="/sign-up" element={<Page><LiveSignUpPage /></Page>} />
        <Route path="/auth/callback" element={<Page><AuthCallbackPage /></Page>} />
        <Route path="/forgot-password" element={<Page><LiveForgotPasswordPage /></Page>} />
        <Route path="/reset-password" element={<Page><LiveResetPasswordPage /></Page>} />
        <Route path="/invite" element={<Page><LiveInvitePage /></Page>} />
        <Route path="/invite/:token" element={<Page><LiveInvitePage /></Page>} />
        <Route path="/get-started" element={<Page><GetStartedPage /></Page>} />
        <Route path="/request-workspace" element={<Page><LiveRequestWorkspacePage /></Page>} />
        <Route path="/verify-certificate" element={<Page><LiveVerifyCertificatePage /></Page>} />
        <Route path="/access-denied" element={<LiveAccessDenied />} />
        <Route path="/session-expired" element={<LiveSignInRequired />} />
        <Route path="/terms" element={<Page><LegalPage document="terms" /></Page>} />
        <Route path="/privacy" element={<Page><LegalPage document="privacy" /></Page>} />
        <Route path="/cookies" element={<Page><LegalPage document="cookies" /></Page>} />
        <Route path="/help" element={<Page><HelpPage /></Page>} />
        {AboutPage ? <Route path="/about" element={<Page><AboutPage /></Page>} /> : null}
        {ContactPage ? <Route path="/contact" element={<Page><ContactPage /></Page>} /> : null}

        <Route element={<WorkspaceFrame />}>
          <Route path="/catalog" element={<Page whenKnown><LiveCatalog /></Page>} />
          <Route path="/courses/:courseId" element={<Page whenKnown><LiveCourseDetail /></Page>} />
          <Route element={<RequireSignedIn />}>
            <Route path="/home" element={<HomeRedirect />} />
            <Route path="/learn" element={<Page><LiveLearnerDashboard /></Page>} />
            <Route path="/my-courses" element={<Page><LiveMyCourses /></Page>} />
            <Route path="/profile" element={<Page><LiveProfile /></Page>} />
            <Route path="/certificates" element={<Page><LiveMyCertificates /></Page>} />
            <Route path="/certificates/:certificateId" element={<Page><LiveMyCertificates /></Page>} />
            <Route path="/learn/courses/:courseId/lessons/:lessonId" element={<Page><LiveLessonPage /></Page>} />
            <Route path="/learn/courses/:courseId/quizzes/:quizId" element={<Page><LiveQuizPage /></Page>} />
            <Route path="/learn/courses/:courseId/complete" element={<Page><LiveCompletion /></Page>} />

            <Route path="/o/:orgSlug/teach" element={<RequireOrgRole roles={['instructor', 'org_admin']} />}>
              <Route index element={<Page><LiveInstructorDashboard /></Page>} />
              <Route path="courses" element={<Page><LiveInstructorCourses /></Page>} />
              <Route path="courses/:courseId" element={<Page><LiveCourseEditor /></Page>} />
              <Route path="courses/:courseId/quizzes/:quizId" element={<Page><LiveQuizBuilder /></Page>} />
              <Route path="courses/:courseId/preview" element={<Page><LiveLessonPreview /></Page>} />
              <Route path="courses/:courseId/preview/:lessonId" element={<Page><LiveLessonPreview /></Page>} />
              <Route path="learners" element={<Page><LiveTeachLearners /></Page>} />
            </Route>
            <Route path="/o/:orgSlug/manage" element={<RequireOrgRole roles={['org_admin']} />}>
              <Route index element={<Page><LiveOrgAdminDashboard /></Page>} />
              <Route path="members" element={<Page><LiveOrgPeople /></Page>} />
              {/* Invitations are a view of People; links sent or saved before still arrive. */}
              <Route path="invitations" element={<Navigate to="../members?tab=invitations" replace />} />
              <Route path="settings" element={<Page><LiveOrgSettings /></Page>} />
              <Route path="certificates" element={<Page><LiveOrgCertificates /></Page>} />
              <Route path="certificates/:designId" element={<Page><LiveOrgCertificates /></Page>} />
            </Route>
            <Route path="/admin" element={<RequirePlatformAdmin />}>
              <Route index element={<Page><LivePlatformOverview /></Page>} />
              <Route path="organizations" element={<Page><LivePlatformOrganizations /></Page>} />
              <Route path="organizations/new" element={<Page><LiveOrganizationCreate /></Page>} />
              <Route path="organizations/:orgId" element={<Page><LivePlatformOrganizationDetail /></Page>} />
              <Route path="organizations/:orgId/review" element={<Page><LivePlatformOrganizationDetail /></Page>} />
              <Route path="requests" element={<Page><LiveOrganizationRequests /></Page>} />
              <Route path="requests/:requestId" element={<Page><LiveOrganizationRequestDetail /></Page>} />
              <Route path="users" element={<Page><LivePlatformUsers /></Page>} />
              <Route path="courses" element={<Page><LivePlatformCourses /></Page>} />
              <Route path="courses/:courseId" element={<Page><LiveCourseEditor /></Page>} />
              <Route path="courses/:courseId/quizzes/:quizId" element={<Page><LiveQuizBuilder /></Page>} />
              <Route path="courses/:courseId/preview" element={<Page><LiveLessonPreview /></Page>} />
              <Route path="courses/:courseId/preview/:lessonId" element={<Page><LiveLessonPreview /></Page>} />
              <Route path="reports" element={<Page><LivePlatformReports /></Page>} />
              <Route path="video-reviews" element={<Page><LiveVideoReviews /></Page>} />
              <Route path="video-reviews/:submissionId" element={<Page><LiveVideoReviewDetail /></Page>} />
              <Route path="youtube" element={<Page><LiveVideoStorage /></Page>} />
            </Route>
          </Route>
        </Route>

        {extraRoutes}
        <Route path="*" element={<NotFound />} />
      </Routes>
      </ConnectionProvider>
    </SessionProvider>
  )
}
