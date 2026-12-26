import { Navigate, useLocation, useParams } from 'react-router'

/**
 * The quiz builder's own page is gone: a quiz is edited in its course (QuizEditor.tsx). Old addresses,
 * .../courses/:courseId/quizzes/:lessonId, open that lesson there.
 */
export default function LiveQuizBuilder() {
  const { quizId: lessonId = '' } = useParams()
  const { pathname } = useLocation()
  return <Navigate to={`${pathname.replace(/\/quizzes\/[^/]+\/?$/, '')}?tab=content&lesson=${encodeURIComponent(lessonId)}`} replace />
}
