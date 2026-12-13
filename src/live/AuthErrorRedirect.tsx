import { Navigate, useLocation } from 'react-router'
import { strayAuthProblem } from '../lib/auth-errors'

// Pages that handle sign-in errors themselves.
const HANDLED_HERE = ['/auth/callback', '/sign-in', '/forgot-password', '/reset-password']

/*
 * Task 2-4: a sign-in that failed after the provider's screen must say so, on whatever page Supabase
 * returns the person to. Found on staging (8 December 2026): Google's account chooser was left open
 * for more than an hour, Supabase answered "OAuth state has expired" and sent the person to the home
 * page, which showed nothing. Now they go to the sign-in page with the plain message for the reason.
 */
export function AuthErrorRedirect() {
  const { pathname, search, hash } = useLocation()
  if (HANDLED_HERE.includes(pathname)) return null
  const problem = strayAuthProblem(search, hash)
  if (!problem) return null
  return <Navigate to={`/sign-in?error=${problem}`} replace />
}
