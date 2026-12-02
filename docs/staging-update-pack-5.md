# Staging update pack 5 (P7 and P11 backend: migrations 0029–0032)

**Status:** prepared 2 December 2026 by Claude under Owen's authorisation of the same day. Not run. Every
step on staging is an owner operation and needs Owen's explicit go (agreement v1.2, A-1, A-26).
**Target:** `aqs-staging` (ref `txpaszokduxewyojrnmq`) only. Never `eeoofujuouquhnxkpffs`.
**Prerequisites:** packs 3 and 4 complete and checked (0001–0028 on staging); the integration branch holds
`be/backend-final`; a new verified backup (A-27).
**Procedures not repeated here:** migration steps as in packs 3 and 4; backup `docs/runbooks/backup-restore.md`;
email `docs/runbooks/email-delivery.md`; certificates `docs/runbooks/certificates.md`.

## 1. What changes

| Item | File | Effect |
| --- | --- | --- |
| 0029 (P7, CFI-8; D33 redesign R1 with both amendments) | `20261201120000_0029_identity_linking_r1.sql` | Any approved sign-in method whose **verified** email matches can accept an invitation; an unverified extra identity no longer blocks; a different-email identity proves nothing |
| 0030 (P11, A10) | `20261201130000_0030_course_documents.sql` | Course-level documents; one limit of 50 pending uploads per course |
| 0031 (P11, Q-9) | `20261201140000_0031_review_fixes_q9.sql` | Decline reason for applicants (A4); certificate retry cap and back-off (M2); PDF attachment (A11); `queue_invitation_email` re-checks the inviter (L3) |
| 0032 (P10 and A-20 reviews, 2 Dec) | `20261202120000_0032_review_fixes_2026_12_02.sql` | Requests beyond the hourly cap are stored with emails held; lost claims cannot record results; unregistered template files are cleaned up |
| Edge Functions (redeploy) | `email-send`, `certificate-generate`, `organisation-request` | Pass the claimed attempt (needs 0032); applicant emails repeat no typed text; IPv6 counted by /48 |

## 2. Order (each step separately approved)

0. Backup and restore check; record the migration history (must end at 0028) and advisor counts.
1. 0029. Check: `accept_invitation` and `caller_verified_email` present; the Google sign-in and an
   invitation acceptance still work.
2. 0030. Check: `begin_course_resource_upload` executable by `authenticated` only.
3. 0031. Check: `decline_organization_request(uuid, text, text)` exists; the two-argument call still works.
4. 0032. Check: `email_mark_failed(uuid, text, boolean, integer)` exists, the 3-argument one does not;
   `organization_requests.emails_held_at` exists.
5. Redeploy `email-send`, `certificate-generate`, `organisation-request` **only after step 4**: the new
   versions send `p_attempt`, which the database accepts only from 0032.
6. Only now schedule `certificate-generate` if pack 4 left it unscheduled (pack 4, L5 note).

**Undo:** in reverse order. Functions: redeploy the previous versions first. Migrations: the rollback files
`0032_…`, `0031_…`, `0030_…`, `0029_…` in `supabase/rollbacks/`, one at a time (each runs as one
transaction). 0031 drops stored applicant reasons; 0030 deletes course-level document rows (export first).

## 3. Settings needed before email or other providers are switched on (Owen)

- **Confirm email must stay ON** (email auto-confirm off). 0029 trusts an `email` identity only when Supabase
  Auth has marked it verified (`identity_data.email_verified`). Supabase Auth sets that flag when the person
  confirms their address (`signupVerify` in `supabase/auth`, checked 2 December 2026). With auto-confirm on,
  the flag would not mean that the address was proved.
- Known, safe gaps (they refuse, never admit): users created by an admin with `email_confirm: true`
  (supabase/auth#1577) and addresses confirmed only through a password-recovery link keep the flag false,
  so they cannot accept invitations until they confirm their address.
- Leaked-password protection (Auth → Password security) is off on staging (advisor, 2 Dec 2026): it needs the Pro plan or above (the organization is on the free plan), so decide before email-and-password sign-in is offered.
- Provider set-up for Apple and LinkedIn (`linkedin_oidc`) and the email sender: `docs/auth-providers.md`.

## 4. Checks on the test website

| # | Check | Covers |
| --- | --- | --- |
| 1 | A new email-and-password account confirms its address, then accepts an invitation to that address; before confirming, it is refused | 0029, CFI-8 |
| 2 | A Google staff account that also signs in with LinkedIn (same address) keeps its organisation access | 0029 (R1 amendment a) |
| 3 | Instructor adds two course documents; an enrolled learner opens a downloadable one; an outsider is refused | 0030, A10 |
| 4 | Decline with a reason for the applicant: the email carries the reason and the reference only | 0031, A4, P10 M1 |
| 5 | A certificate is generated and emailed with its PDF attached | 0031, A11 |
| 6 | `select status, attempts from private.email_outbox order by created_at desc limit 5` after a send: no row stuck in `sending` | 0032 |
