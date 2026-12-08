// Task 5-7: what the site may keep in the browser, compared with the Cookie Policy ("essential" only).
// Every key the site writes must match this list. The browser test (live-legal.spec.ts) checks the pages,
// and tests/unit/storage-allowlist.test.mjs checks the list against the installed sign-in library.
//
// Sign-in (essential). @supabase/auth-js 2.117 keeps, under the storage key `sb-<project>-auth-token`:
//   - the session itself: `sb-<project>-auth-token`;
//   - one code verifier per sign-in that is in progress (Google, email link, password reset):
//     `sb-<project>-auth-token-flow-<flow id>-code-verifier`, at most 5 at a time; the flow id has the
//     library's own shape (PKCE_FLOW_ID_PATTERN: 8 to 64 of a-z, A-Z, 0-9, _ and -);
//   - the list of those flows: `sb-<project>-auth-token-flows-code-verifier`;
//   - a copy of the newest verifier for older links: `sb-<project>-auth-token-code-verifier`.
// Found on the real staging site on 8 December 2026: the first version of this list allowed only the session
// and the last key, because the mocked browser test never runs the library's real sign-in code.
export const ALLOWED_LOCAL: RegExp[] = [
  /^sb-[a-z0-9]+-auth-token(?:-code-verifier|-flows-code-verifier|-flow-[A-Za-z0-9_-]{8,64}-code-verifier)?$/,
]

// A pending invitation, for this tab only (essential).
export const ALLOWED_SESSION: RegExp[] = [/^aqs\.invite-token$/]

export const isAllowedLocalKey = (key: string): boolean => ALLOWED_LOCAL.some((allowed) => allowed.test(key))
export const isAllowedSessionKey = (key: string): boolean => ALLOWED_SESSION.some((allowed) => allowed.test(key))
