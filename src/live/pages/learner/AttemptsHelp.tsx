import { Link } from 'react-router'
import type { Enrollment } from '../../data/learning'

/** Issue 68: whom to ask when a quiz has no attempts left, by how the person enrolled. */
export function AttemptsHelp({ source }: { source: Enrollment['source'] | undefined }) {
  if (source === 'assigned') return <>Ask your organization administrator what you can do next.</>
  return (
    <>
      <Link to="/contact">Contact AQS</Link> if you need help.
    </>
  )
}
