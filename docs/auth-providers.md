# Sign-in providers: setup and verification (D42)

The app's sign-in and sign-up pages (`/sign-in`, `/sign-up`) support Google, LinkedIn (learners only) and
email with a password (D42 final, 7 December 2026: Apple and Facebook are permanently excluded) through Supabase Auth. A method appears only when it is listed in the
deployment's `VITE_AUTH_PROVIDERS` (Google is always shown). **Switch a method on only after its
provider is configured in Supabase Auth and verified**, otherwise its button cannot complete.

Hosted configuration below is staging work covered by Owen's standing authorisation of 7 December 2026
(staging only; production needs separate approval). Provider credentials (client secrets) are entered by
Owen in the provider and Supabase dashboards. Never paste secrets into the repository, chat or tickets.

| Method | Code (this repository) | Hosted configuration | Status |
| --- | --- | --- | --- |
| Google | Built and in use | Done earlier (staging) | Working on staging (earlier evidence) |
| Email and password | Built; tested with a mocked Supabase API | Not done | Not verified |
| Apple | Removed (D42 final, 7 December 2026) | Must stay disabled | Excluded |
| LinkedIn | Built on `fe/d42-linkedin-provider` (`linkedin_oidc`), in the pull request into PR #61's branch `be/integrate-p1-p11-backend`; pending Owen's review and merge; tested with a mocked Supabase API only | Not done | Not verified |

## Shared settings (Supabase dashboard → Authentication → URL configuration)

- **Site URL:** the site's address (staging: the Render URL).
- **Redirect URLs:** `https://<site>/auth/callback**` must be listed (already needed for Google).
  LinkedIn and the email confirmation link return there too.

## Email and password

Supabase dashboard → Authentication → Providers → Email:

1. Enable the Email provider and allow new users to sign up.
2. **Confirm email: on** (recommended). New accounts get a link and no session until they open it.
3. Password settings: minimum length **8** (the form asks for 8); consider requiring letters and
   digits, and leaked-password protection where the plan offers it.
4. Email sending: the built-in sender is rate-limited and meant for testing. Before real users,
   set up custom SMTP (Authentication → Emails → SMTP) with an AQS sending address, and review the
   "Confirm signup" template text.

Password reset ("Forgot your password?", `/forgot-password`, `/reset-password`): pull request #69 (7 December
2026), built from the prepared P7 branch `handover/fe-p7-password-reset`. The reset link returns through
`/auth/callback?next=/reset-password` (PKCE). Staging evidence on 7 December 2026: the reset email arrives from
the Gmail sender and its link signs the user in; the screens themselves are verified only with a mocked API until
#69 is deployed. A reset or confirmation link works only in the browser that asked for it (PKCE); the app now
explains this instead of showing a sign-in error. Identity note: 0029 is applied, so the earlier warning about an
`email` identity no longer applies; staff invitations still need Google (D42 final).

## Apple (excluded)

Apple is permanently excluded from AQS (D42 final, 7 December 2026). There is nothing to set up: keep the
Apple provider **disabled** in Supabase Auth, and never list `apple` in `VITE_AUTH_PROVIDERS` (it is ignored
anyway). No Apple Developer account is needed.

## LinkedIn

Needs a LinkedIn developer app (owner). LinkedIn asks for a LinkedIn Company Page to link the app to.

1. LinkedIn Developers → create an app, linked to the AQS Company Page.
2. Products: add **Sign In with LinkedIn using OpenID Connect**. Check that the scopes `openid`,
   `profile` and `email` are listed on the Auth tab.
3. Auth tab → **Authorized redirect URLs:** `https://<project-ref>.supabase.co/auth/v1/callback`.
   Note the **Client ID** and **Client Secret**.
4. Supabase dashboard → Authentication → Providers → **LinkedIn (OIDC)**: enable; enter the Client ID
   and Client Secret. Do not use the old "LinkedIn" provider; it is deprecated.
5. In the app, the provider name is `linkedin_oidc`. Add it to `VITE_AUTH_PROVIDERS` only after LinkedIn
   has been configured and verified in Supabase Auth.

Notes: LinkedIn sends the person's name and their primary email address. People often use their work
address on LinkedIn. That does **not** give them staff access: invitations and company-email joining
need a verified Google identity (D33, D40).

## Identity linking

Supabase Auth links a new sign-in to an existing account when both have the same verified email
address, and it does not link to an account whose address is unverified. Today, D33 refuses invitations
and company-email joining for any account that has an identity from a provider other than Google
("any identity from another provider blocks access", 0006 and 0015). So a Google account that gains an
Apple, LinkedIn or email identity loses that access. That conflicts with Owen's requirement of
1 December 2026 (decisions D42): adding a method must not, by itself, remove eligibility.

Owen approved the redesign (R1) and two security amendments on 1 December 2026. A reference
migration (0029) is on branch `be/p7-d33-r1`; D33 stays as it is until Owen authors and applies the
migration through the normal gates. The approved rules:
- Invitations: accepted by any approved method that proves the invited address exactly (verified email,
  same address as the account).
- Company-email joining (D40): still needs a verified Google Workspace identity with a matching domain;
  other linked identities no longer block it.
- Amendment (a): an unverified secondary identity does not, by itself, block an otherwise independently
  verified identity.
- Amendment (b): an identity with a different email address is never treated as the same person. Joining
  it to an account needs a secure linking or account-recovery process (manual linking stays off).

Until 0029 is applied, staff should keep signing in with Google.

## Switching a method on

1. Configure the provider as above.
2. Set the environment variable on the Render service, for example
   `VITE_AUTH_PROVIDERS=google,email` (owner; it is read at build time, so redeploy).
3. Verify on the test website with a synthetic "ZZ Test" account (OD15), and record it:
   - the button opens the provider (or the email form submits) and returns to `/auth/callback`;
   - the person lands on the page they came from (`next`), signed in, as a learner with no
     organization;
   - email: the confirmation email arrives, its link signs the person in, and a wrong password shows
     "The email address or password is not right";
   - until 0029 is applied: an invitation link cannot be accepted with that account (staff access stays
     Google-only); after 0029: it can, only when its verified email is exactly the invited address.

## Local development

The local Supabase stack (`supabase/config.toml`) is unchanged: email sign-up is off and only Google
is configured there. To try the other methods against a local stack, the developer would enable
`[auth.email] enable_signup` (with `enable_confirmations = true`) and the `[auth.external.apple]` /
`[auth.external.linkedin_oidc]` sections with secrets from environment variables, never in the file.
The automated tests use a mocked Supabase API instead (`e2e-live/live-auth-methods.spec.ts`).
