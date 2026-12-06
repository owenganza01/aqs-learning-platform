# Owner authorisation checklist (25 November 2026)

Everything that needs Owen before the 98 tracked items can finish. Do it in this order, in one controlled session if you like. Each line names the prerequisite, the tasks it unblocks, the action and how to verify it.

Part A lists what **you must do personally**: accounts, DNS, secrets, Git, deploys, sign-ins and decisions. Part B lists what **Claude can do once you authorise it** in writing for that step. Nothing in either part has been done.

## Part A: you, personally

| # | Action | Prerequisite | Unblocks (task IDs) | Verify |
|---|---|---|---|---|
| A1 | **Review and commit the integrated patch** on a review branch from `integration` at `5be29c6`; push; open a pull request into `integration`; let CI run | none | everything in the patch: 3-4, 3-6, 7-2, 7-3, 7-4, A1–A15, Q-7 and Q-9 fixes | CI: "Lint, build and unit tests", "Database tests", "Browser tests" green |
| A2 | **Approve the SQL** of 0024–0028 (one review: they are edited in place, never applied) | A1 | A3, A4, A5, A6, A9, A10, A11, 3-4, 3-6, 7-1 (0028 bound) | Written approval in the PR |
| A3 | **Merge** the pull request | A1 green, A2 | as A1 | `integration` head contains the patch |
| A4 | **Confirm update 3's final checks** (0022, 0023, `domain-verify` on staging) | none | 4-1 to 4-8, 7-1, 7-3 to 7-6 | P8 runbook (#53) checks recorded |
| A5 | **Resend:** create the account, add and verify the sending subdomain (DNS records as shown by Resend), create a sending-only API key, add the webhook endpoint | a domain you control | A3, A4, A11 email, 3-6 email, CFI-8 email sign-in later | Domain "Verified" in Resend; see `docs/runbooks/email-delivery.md` ("Exact Resend set-up checklist") |
| A6 | **Set secrets** (names only here): `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `RESEND_WEBHOOK_SECRET`, `EMAIL_SEND_SECRET`, `CERT_GENERATE_SECRET`, `SITE_URL` (Edge Function secrets); `EMAIL_SEND_SECRET` and `CERT_GENERATE_SECRET` also in Vault for the schedules; optionally `AQS_YOUTUBE_CHANNEL_URL` | A5 | A3, A4, A11, Q-4 | `supabase secrets list` shows the names (never the values) |
| A7 | **Run staging update pack 4** steps 0–9 (`docs/staging-update-pack-4.md`): backup, 0024 → 0028, secrets, deploy `email-send`, `email-webhook`, `certificate-generate`, `certificate-url`, `certificate-verify`; redeploy `organisation-request`, `media-url`, `invitations`; schedules; promote the frontend last | A3, A4; A5–A6 for the email steps | all additions on staging | Each step's own check in the pack |
| A8 | **Run the pack 4 checks** 1–9 on the test website with synthetic data, signing in with your test Google accounts | A7 | A2–A11 real-service evidence, 3-4, 3-6, 7-3 to 7-6 | Results logged; Claude can read them back (B2) |
| A9 | **P2 staging actions still open:** one org-only draft course in ZZ Test Org A (Account 2); `npm run test:staging` with Account 2/3 tokens; a published public course for CFI-6 | none | PRES-4, CFI-6 | Script output; outsider refused |
| A10 | **Video check:** one upload under 50 MB with captions; set `AQS_YOUTUBE_CHANNEL_URL` | A6 | Q-4 | Upload, player, captions and review on staging |
| A11 | **Domain admission (4-8):** follow `docs/runbooks/staging-domain-admission-checks.md` with your test domain and Workspace account | A4; OD-16 inputs | 4-1 to 4-8 | One real join, one real refusal recorded |
| A12 | **Providers and D42** (only if you choose OD-7 (a)): configure email, Apple and Facebook in Supabase, Apple and Meta; confirm D42 in writing | A5 (Resend as SMTP for email sign-in) | CFI-8 (P7) | Each provider signs in on staging; invitations stay Google-only |
| A13 | **Content and decisions** in `docs/owner/owner-decision-register.md` (OD-1 to OD-18) | none | 2-3, 5-1 to 5-5, 5-7, 8-4, 1-11, CFI-2, CFI-3, CFI-5, CFI-10, A12 remainder | Each decision recorded |
| A14 | **Sign-off batch**: the 21 tasks that meet their criteria (see the accounting) | none | formal Complete | Your written sign-off |
| A15 | **Freeze** the release candidate after A7–A13 and ask for P9 (Q-6, Q-8, 4-8 evidence), then P10 (fresh reviewer, Q-7), then P11 (Q-9) | everything above | Q-6, Q-7, Q-8, Q-9 | Plan acceptance for Phase 6 |

## Part B: Claude, after you authorise each step in writing

| # | What Claude can do | Needs from you | Tasks |
|---|---|---|---|
| B1 | Prepare the pull-request text, commit message and review notes for A1 | "Prepare the PR" | all |
| B2 | Read-only checks on staging through the Supabase connector: migration history, function list, grants, the queries in the pack 4 and domain-admission procedures | Written go for read-only access to `aqs-staging` | A7, A8, A11 evidence |
| B3 | Fill in the evidence log and the 98-item accounting from your results | Your results | all |
| B4 | Update the Drive Progress Tracker and Task List from the accounting | "Update the trackers" | all |
| B5 | Apply content you supply (legal PDFs and text versions with fingerprints, sign-in sentence, About/Contact, video ids, photos) as a pull request | The content (OD-1 to OD-5) | 2-3, 5-1 to 5-5, CFI-2, CFI-5, CFI-10 |
| B6 | Apply the spelling choice and the held copy edits as a pull request | OD-8, OD-15 | A12 |
| B7 | Run P9's automated regression on the frozen commit and the Q-8 accessibility pass | A15 | Q-6, Q-8 |

Claude never sets secrets, creates accounts, changes DNS, applies migrations, deploys, promotes, commits, pushes, merges or sends real email unless you change that rule in writing for a named step.
