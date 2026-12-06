# Contract p7-1: sign-in providers and invitation identity

Plan tasks: CFI-8 (P7)
Status: backend ready to merge into `integration` in pull request #61 (5 December 2026, Owen's instruction to integrate the approved backend); Owen merges it. 0029 is not yet applied on staging, so staging still runs the Google-only rule until pack 5 step 1. Franco records his agreement, or any change he needs, in his pull request (A-13).
Migration number reserved: 0029 (`supabase/migrations/20261201120000_0029_identity_linking_r1.sql`, D33 redesign R1 with both approved amendments)

Approved sign-in methods (Owen, 1 December 2026; decisions D42): **email, Google, Apple, LinkedIn**.
Facebook is not included.

## What each provider needs (owner actions; names only, never values)

| Method | Supabase provider name | Owen sets up outside the repository | Redirect URL |
| --- | --- | --- | --- |
| Google | `google` | Done earlier on staging | `https://<project-ref>.supabase.co/auth/v1/callback` |
| Email | `email` | Email provider on; "Confirm email" on; minimum password length 8; custom SMTP sender and the "Confirm signup" and "Reset password" templates | Confirmation and reset links return to `https://<site>/auth/callback` |
| Apple | `apple` | Apple Developer Program: App ID, Services ID (the client ID), Sign in with Apple key; client secret JWT (renew at most every six months) | `https://<project-ref>.supabase.co/auth/v1/callback` |
| LinkedIn | `linkedin_oidc` | LinkedIn developer app linked to the AQS Company Page; product "Sign In with LinkedIn using OpenID Connect"; scopes `openid`, `profile`, `email`. Not the old `linkedin` provider | `https://<project-ref>.supabase.co/auth/v1/callback` |

Shared: Supabase Site URL = the site address; Redirect URLs list `https://<site>/auth/callback**`.

Environment variables (names only):
- `VITE_AUTH_PROVIDERS` (Render, build time): comma-separated list of switched-on methods, for example
  `google,apple,linkedin_oidc,email`. Google is always shown. Switch a method on only after its provider
  is configured and checked on staging.
- Provider secrets live only in Supabase Auth settings (hosted) or, for a local stack, in environment
  variables referenced from `supabase/config.toml` (`env(...)`), never in the file itself.

## Function: public.preview_invitation(p_token text)

Who may call: signed-in people (`authenticated`). Anonymous callers are refused.
Returns: `organization_name text, role org_role, expires_at timestamptz, email_matches boolean`
(always true on a returned row). One row only when the invitation is pending, not expired, the
organisation is not suspended, and the caller's proven email equals the invited email.
Proven email before 0029 is applied (D33, still the rule on staging): a verified Google identity only; any identity from another provider blocks.
Proven email after 0029 (R1 and its two amendments, approved by Owen 1 Dec 2026; not yet applied): a
verified Google, Apple, LinkedIn or email identity with exactly the same address as the account. Other
identities do not block, including an unverified one (amendment a). An identity with a different address
proves nothing for that address (amendment b).
Errors: none; a refused or unknown token returns no row (it reveals nothing).
pgTAP contract check: `035_verified_google_identity` and `038_identity_redesign` (test 037 was superseded by
038 and is not in the repository).

## Function: public.accept_invitation(p_token text)

Who may call: signed-in people.
Returns: `uuid` (the membership id).
Errors:
- `forbidden` (42501): "AQS: this invitation needs a verified Google account with the invited email"
  (before 0029); "AQS: this invitation needs a verified account with the invited email" (after 0029). Checked
  before any status or expiry message, so a refusal reveals nothing about the invitation.
- `forbidden` (42501): you created this invitation; the inviter is no longer authorised.
- `rule` (P0001): the invitation is accepted, revoked or expired; the organisation is suspended; the
  membership is suspended.
- "AQS: invalid invitation link" for a malformed or unknown token.
pgTAP contract check: as above.

How the frontend explains a 42501 refusal: the database gives the same answer for "wrong address" and
"address not confirmed yet", on purpose, so that a refusal reveals nothing about the invitation. The
screen therefore shows one message that covers both, for example: "This invitation needs you to be
signed in with the invited email address, confirmed. If you signed up with email and password, open the
confirmation email first, then try again." Do not try to tell the two cases apart from this error.
With "Confirm email" on (pack 5, section 3), an unconfirmed email-and-password account cannot sign in
at all: Supabase Auth refuses `signInWithPassword` with its own "Email not confirmed" error, and the
sign-in screen shows the "confirm your email first" message from that error.

## Function: public.claim_domain_membership()

Who may call: signed-in people; at most 20 attempts per person per hour.
Returns: JSON `{ "status": "joined" | "already_member" | "not_eligible", "org_id"?, "org_name"? }`.
Only a verified Google Workspace identity whose `hd` matches a verified, enabled company domain is
admitted (D40). Apple, LinkedIn and email accounts always get `not_eligible`. After 0029, other linked
identities no longer block an eligible Workspace account.
Errors: "AQS: too many attempts; please try again later" (54000).
pgTAP contract check: `096_organization_domains`, `038`.

## Supabase Auth calls the sign-in screens make (no AQS database function)

| Screen | Call | Notes |
| --- | --- | --- |
| Sign-in, sign-up | `signInWithOAuth({ provider })` with `google`, `apple`, `linkedin_oidc` | PKCE; returns to `/auth/callback?next=…` |
| Sign-in | `signInWithPassword` | email only |
| Sign-up | `signUp` with `full_name` in user metadata | the profile trigger (0002) needs an email |
| Forgot password (`/forgot-password`) | `resetPasswordForEmail(email, { redirectTo: /auth/callback?next=/reset-password… })` | the screen never says whether the address has an account |
| Choose a new password (`/reset-password`) | `updateUser({ password })`, then `signOut({ scope: 'others' })` | other sessions end (owner requirement, 1 Dec 2026) |

Owen's hosted settings these need: the "Reset password" email template and the custom SMTP sender;
`/auth/callback**` on the redirect allow-list (already needed). Whether a recent sign-in is required to
change a password (Supabase "secure password change") is part of the session design (N-10).

## Screens that use it

`/sign-in`, `/sign-up`, `/auth/callback`, `/forgot-password`, `/reset-password`, the invitation page, and the one-time company-email join
after sign-in.

Invitation page (reference `fe/p7-password-reset` `09d4381`): the Google button keeps Google's account
chooser. Where other methods are switched on, "Sign in another way" goes to `/sign-in?next=/invite`;
the token waits in the tab's session storage. Before 0029 is applied, the database still accepts
invitations only from a verified Google sign-in, so the other methods must not be switched on in a
deployment until 0029 is there.

## Evidence

Sandbox (PostgreSQL 16, 5 December 2026, branch `be/integrate-p1-p11-backend`, pull request #61): 038 passes inside the full
suite (see the pull request for counts); rollback 0029 passes. Test 037 recorded the pre-R1 rule and is
superseded (never merged).
Staging: not yet. Each provider is checked on staging after Owen configures it (P7 acceptance).
