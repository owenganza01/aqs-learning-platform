# AQS Learning Platform: technical handover (authoritative)

Consolidated 15 December 2026 by Franco's Claude, under the owner's handover instruction of 15 December 2026
("take ownership of the AQS technical completion process").
This file replaces the scattered handover notes as the **single starting point**.
`docs/decisions.md` remains the authoritative product record; where this file and `decisions.md` disagree,
`decisions.md` wins and this file is corrected.

Evidence labels:
- **repository**: in Git;
- **sandbox**: a throwaway PostgreSQL 16;
- **mocked**: Playwright with a mocked API;
- **CI**: GitHub Actions;
- **staging**: checked on the real staging services;
- **production**: does not exist yet.

"Reported" is never "verified".

## 1. Authority and who does what

| Who | Role |
|---|---|
| Owen (project owner) | Product decisions, `docs/decisions.md`, account ownership (Supabase organisation, Cloudflare, Google, Render, YouTube channel), approving reviews and merges into `integration` and `feature/first-release`, and **every production action**. |
| Franco | Human approval authority on Franco's side; signs in where a person must. |
| Franco's Claude | Implementation, infrastructure on staging, testing, defect fixing, regression, production-readiness preparation, and this document. |

Standing rules (owner instructions of 9, 14 and 15 December 2026):
- **No production deployment or production change without the owner's explicit written approval.**
- No paid service, subscription or legal commitment.
- Staging: synthetic "ZZ" data only. Every migration needs a verified backup, a tested rollback and post-apply checks.
- Never touch the legacy Supabase project `eeoofujuouquhnxkpffs`. Never `supabase link` or `supabase db push`. Never start Docker Desktop.
- Secrets are typed only into the provider's dashboard by the person who holds them. They never go into chat, Git, logs or reports.
- Never grant Platform Admin (F6: owner-run, audited SQL only).
- Do not weaken tests, RLS, tenant isolation, the D39 two-gate video review or branch protection.
- Applied migrations are never edited (T1).
- Branch rule on `integration` and `feature/first-release`: one approving review by someone other than the author. Owen reviews and merges.

Order of authority: the owner's latest written decision → `docs/decisions.md` → the approved plan (P1–P22) → `CLAUDE.md` → this file → `docs/agent-handoff.md` → `AGENTS.md`.

## 2. System

| Part | Technology | Where |
|---|---|---|
| Web app | React 19 + TypeScript + Vite | `src/` (live app in `src/live/`); Render static site `aqs-learning-staging.onrender.com` (`render.yaml`) |
| Database, Auth, Storage | Supabase (Postgres, RLS, Auth, Storage) | staging project `aqs-staging`, ref `txpaszokduxewyojrnmq` (Frankfurt, Free plan) |
| Server logic | Supabase Edge Functions (Deno) | `supabase/functions/` |
| Schedules | pg_cron + pg_net, secrets in Supabase Vault | staging |
| Email | Gmail SMTP (development and staging, D-7 Dec) | `email-send` function |
| Public-course video | AQS YouTube channel "AQS Learning" (`UCO4sXOHA80gOEoZfMg5l7_w`), Unlisted, two-gate review (D39) | `youtube-upload`, `youtube-connect`, `youtube-verify` |
| Temporary video storage | Cloudflare R2 bucket `aqs-staging-video-uploads` (private) | `r2-upload` function |

The **database is the security boundary** (D21, D27). Frontend checks are user experience only.

Roles: Platform Admin, Organization Admin, Instructor, Learner. Each client organisation has an isolated workspace.

## 3. Repository and delivery flow

- **Repository:** `github.com/owenganza01/aqs-learning-platform`. Franco's fork `FrancoDivin/aqs-learning-platform` is not used for pushes.
- **Work branches:** `be/…`, `fe/…`, `fix/…`, `docs/…`, branched from `integration`. Each change goes through a pull request into `integration`, with CI fully green.
- **Release:** a pull request `integration` → `feature/first-release`. Merging it auto-deploys staging on Render.
- **`master`:** not used.

State on 15 December 2026, 18:00 UTC (repository evidence):
- `integration` is at `070a726` (#96).
- `feature/first-release` is at `8cb48bf` (#98, merged straight into the release branch). It is 9 commits ahead of `integration`; all are merge commits or #98.
- The next promotion therefore needs `feature/first-release` merged back into `integration`, or #98 cherry-picked.

CI (`.github/workflows`), three required checks:
1. lint, build and unit tests;
2. database tests (pgTAP in a simulated PostgreSQL);
3. browser tests (previews and live mode with a mocked API).

Local commands:
- `npm run lint`, `npm run build && npm run check:build`
- `npm run test:unit`, `npm run test:functions`, `npm run check:functions`
- `npm run test:db` (throwaway PostgreSQL 16; non-root), `bash scripts/db-sandbox/rollback-check.sh`
- `npm run test:e2e`, `npm run test:e2e:live`

Report counts only.

## 4. Product decisions in force (summary; full text in `docs/decisions.md`)

- **Sign-in (D42, amended 15 December 2026):** Google and email with a password only.
  - Apple and Facebook are permanently excluded. **LinkedIn was removed on 15 December 2026.**
  - Staff invitations and company-domain admission are Google-only (D33, D40).
  - Staging Auth (checked 15 Dec, staging evidence): Google on, Email on, LinkedIn (OIDC) off, Apple off.
- **Video (D39):**
  - Public-course video goes to the AQS YouTube channel, Unlisted, after two AQS gates:
    - gate 1: content review by a Platform Admin who is not the submitter;
    - gate 2: a technical check and attach by a Platform Admin who is not the submitter, with a fresh check under 10 minutes.
  - Organisation-only video stays in private Supabase Storage.
  - Since migration 0032, the upload goes **browser → private R2 → worker → YouTube**. The R2 copy is deleted only after YouTube reports the video processed, Unlisted and on the AQS channel.
- **Courses:** the 14 AQS courses are organisation-owned (ZZ Test Org B on staging), members-only, with assigned enrolment (owner B2B decision, 15 Dec).
- **Email:** Gmail SMTP on development and staging. Delivery tracking stops at "accepted". A provider with webhooks (Resend) is an owner decision.

## 5. Staging state (staging evidence, checked 15 December 2026 unless marked)

| Area | State |
|---|---|
| Migrations | 0001–0031 and 0033 applied. **0032 applied on 15 Dec** (owner approval of `00b976d`, backup and checks recorded in `docs/runbooks/r2-youtube-staging.md`). **0034 applied on 15 Dec 20:4x UTC** (D-4, PR #101; same SQL-editor procedure; rollback file in `supabase/rollbacks/`). Latest version `20261215120000`. |
| Database functions of 0032 | All 26 identical to the repository: the same fingerprint of their bodies on staging and in a sandbox built from the migrations (`d726a0d0…`, 15 Dec). |
| Edge Functions | 13 deployed. `r2-upload`, `youtube-connect` and `youtube-upload` were deployed on 15 Dec; their code is identical to `feature/first-release` (repository diff: none) and includes the eight review fixes (`54c8c44`, `c25896d`). |
| Edge secrets (names only) | `AQS_YOUTUBE_CHANNEL_URL` (added 15 Dec during the live test; a public address), `SITE_URL`, `ALLOWED_ORIGINS`, `AQS_REQUEST_HASH_SALT`, `EMAIL_*`, `GMAIL_SMTP_*`, `CERT_GENERATE_SECRET`, `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `YOUTUBE_CHANNEL_ID`, `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_UPLOAD_SECRET` |
| pg_cron | `aqs-email-send` (every 5 min), `aqs-certificate-generate` (every 15 min), `aqs-youtube-upload` (every minute). All active. The worker answers HTTP 200 with its secret (60 runs in the last hour, no failures). |
| YouTube channel | **Connected** ("AQS Learning", 15 Dec 01:19 UTC). The Google app is External in **Testing** status, so the permission **expires 7 days after connection, around 22 Dec 01:19 UTC**. A Platform Admin then reconnects on `/admin/youtube`. Publishing the app removes this limit (owner decision). |
| R2 bucket | CORS allows `PUT, GET, HEAD` with `content-type` from the staging site only (preflight 204). Other origins get 403. Anonymous reads are refused, and the `r2.dev` public address is not enabled. |
| Website | Render build has `VITE_VIDEO_STORE=r2` (the compiled switch defaults to `r2`). CSP allows the R2 host. Served bundle `index-Dp1iVIZd.js`. |
| Accounts | 6 Auth users. 2 Platform Admins, both the owner's Google accounts. Org B has an Org Admin and an Instructor (owner's accounts). Email/password users exist and signed in on 15 Dec. |
| Data | ZZ Test Org A and Org B, ZZ Test Kestrel Training Ltd, and the 14 imported courses (56 modules, 339 lessons, 14 quizzes). Synthetic certificate data. "ZZ R2 YouTube Test Course" (Org B) with five synthetic video submissions from the live test, and two Unlisted test videos on the AQS channel. |

### Verified on staging earlier (reported in `docs/agent-handoff.md` with evidence, 8–15 Dec)

- Organisation request → approval → active workspace.
- Domain screens.
- Email delivery (queued, sent, deduplicated, crash recovery).
- Invitations.
- Certificates end to end.
- Role boundaries.
- The redesign (phases 2 and 3).
- The 14-course import and its learner access rules.
- **The R2 → YouTube journey end to end (15 Dec):** submit, preview from R2, review by a second Platform Admin, automatic Unlisted upload, R2 deletion, gate 2, attach, playback, cleanup, failure and retry, and the D39 self-review refusal. Evidence: `docs/progress/r2-youtube-live-test-2026-12-15.md`.

### Not yet verified on staging

- Signed-in Org Admin and Instructor dashboards after the latest deploy.
- Company-domain admission with a real domain.
- A public course in the catalogue.

## 6. Status by area

| Area | Implemented in code | CI | Staging | Notes |
|---|---|---|---|---|
| Core platform (orgs, roles, courses, enrolments, quizzes, certificates, invitations, email) | yes | green | deployed and verified (8–15 Dec) | |
| Redesign phases 2–3 | yes | green | deployed and verified | D-2 breadcrumb deviation documented |
| 14-course import | yes | green | imported and verified | `docs/progress/course-replacement-2026-12-15.md` |
| R2 upload + YouTube worker (0032) | yes | green; independently reviewed by an AI reviewer, 8 findings fixed | **live journey verified 15 Dec** (`docs/progress/r2-youtube-live-test-2026-12-15.md`); three small frontend defects fixed in a separate PR, not yet on staging | human review of PR #66 never given (merged by the owner) |
| LinkedIn removal | yes (this change) | pending | nothing to deploy server-side; provider already off | D42 amendment |
| Company-domain admission | yes | green | not verified | needs a real domain + Cloud Identity Free |
| Production | runbook draft only | — | — | `docs/runbooks/production-setup.md`; gate items open |

## 7. Open items and owners

| # | Item | Owner of the next step |
|---|---|---|
| 1 | ~~Live R2 → YouTube journey on staging~~: run on 15 Dec, all checks passed except the channel-disconnect variant of the failure path (needs the channel owner). Defects D-1 to D-3 fixed in a separate PR | Done; owner may test personally. Review and merge the fix PR |
| 2 | YouTube permission expiry (Testing status). Recommendation: publish the Google app without verification, then reconnect once (`docs/runbooks/youtube-oauth-publishing.md`). The staging channel is **disconnected** since 15 Dec 20:43 for the disconnect test; one ZZ job waits | Owner: publish and reconnect (5 minutes) |
| 3 | PRs #99–#102 are green but cannot be merged: the "Release branches" ruleset needs a non-author approval, and Franco's account is not an admin. Then promote to staging | Owner: approve, or add a bypass for Franco's account (`docs/release/final-release-checklist.md` §6) |
| 4 | Company-domain admission test (4-1 to 4-8) | Owner: a domain with DNS control + Cloud Identity Free |
| 5 | Legal documents, sign-in sentence, contact details, photos, two tutorial videos | Owner (business and legal content) |
| 6 | Product decisions: spelling T1/T2, 8-4, CFI-3, 1-11, gate G-B | Owner |
| 7 | Paid items if wanted: Supabase Pro (leaked-password protection), Resend (delivery events) | Owner (cost) |
| 8 | ~~Auth email rate of 5 an hour on staging~~: already set (checked 15 Dec, staging evidence) | Done |
| 9 | Independent human security review (Q-7) | Owner arranges |
| 10 | Production set-up (CM5) | Owner approval, step by step |

## 8. Where things are documented

| Document | Use |
|---|---|
| this file | Start here |
| `docs/release/final-release-checklist.md` | Release state, backups and rollback, temporary access to remove, blockers |
| `docs/runbooks/youtube-oauth-publishing.md` | Ending the 7-day YouTube permission expiry |
| `docs/decisions.md` | Product decisions (authoritative) |
| `docs/agent-handoff.md` | Running log of positions by date (history below the top entry) |
| `docs/runbooks/r2-youtube-staging.md` | R2/YouTube set-up, status and the live test procedure |
| `docs/staging-runbook.md`, `docs/runbooks/*` | Staging operations, backup and restore, email, certificates, monitoring, incident |
| `docs/progress/autonomous-run-2026-12-15.md` | Last consolidated run report (14–15 Dec) |
| `docs/progress/course-replacement-2026-12-15.md` | Course import record |
| `docs/auth-providers.md` | Sign-in providers |
| `docs/security/` | Advisor exceptions and security notes |
| `docs/owner/` | Owner decision register and authorisation checklist |
| `docs/developer-handoff.md`, `docs/cm*-*.md`, `docs/staging-update-pack-*.md` | **History** (CM1–CM5 era); not current instructions |

**INTEGRATION-LOG.md:** no such file exists on any branch of the repository or of Franco's fork (checked 15 Dec).
Its role is covered by `docs/agent-handoff.md` (positions by date) and `docs/progress/` (run reports).
