# AQS Learning Platform: technical handover (authoritative)

> **State on 26 December 2026:** `docs/final-handover.md`. This file describes the system and the close-out of 18 December.

Consolidated 15 December 2026, close-out state updated 18 December 2026, by Franco's Claude, under the owner's handover instruction of 15 December 2026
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
- **production**: set up on 22 December 2026 (`docs/production-results-2026-12-22.md`); no go-live approval yet.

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
- Branch rule on `integration` and `feature/first-release`: one approving review by someone other than the author. Since 16 Dec the owner has granted a merge bypass: Franco's Claude merges after CI is green.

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

State: see section 5. `feature/first-release` is promoted from `integration` with a merge commit, so both carry the same code after each release.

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

## 5. Close-out state (18 December 2026)

This section replaces the 15 December snapshot. Evidence labels as above.

### Delivered and verified

| Area | Evidence |
|---|---|
| Core platform: organisations, roles, courses, enrolments, quizzes, certificates, invitations, email | staging, 8–18 Dec |
| Workspace request → approval → active workspace | staging |
| 14-course import, organisation-only with assigned enrolment | staging (`docs/progress/course-replacement-2026-12-15.md`) |
| R2 → YouTube video journey, D39 gate 1 and gate 2 by a Platform Admin who is not the submitter | staging, 15–18 Dec: both ZZ clips checked against the AQS channel and attached; a video from another channel was refused at gate 2 |
| Invitation email | staging, 18 Dec: a real Org Admin invitation was accepted by Gmail SMTP on the first attempt, arrived in the inbox, and its link carried the token only in the `#` fragment; the invite page refused it for a different signed-in account |
| Sign-in: Google and email with password only; Confirm email on; anonymous sign-in refused; weak passwords refused by the server; sign-in redirects limited to the staging site | staging, 18 Dec (`npm run test:auth-config`: 10 passed) |
| Security fixes released 16–18 Dec: migrations 0035 and 0036, function and dependency updates (PRs #109–#116) | CI and staging |
| Daily limits on workspace-request emails and documents (migration 0037, PR #117) | CI; applied on staging 18 Dec 21:07 UTC and read back (`docs/agent-handoff.md`) |
| Legal pages render the supplied documents word for word, marked provisional | repository and staging |

### Temporary access
Franco's account has **no** Platform Admin role on staging (last temporary grant revoked 18 Dec 09:09 UTC,
audited). Two Platform Admins remain, both the owner's accounts.

### Not complete (and why)

| Item | Why it is not done | Who acts next |
|---|---|---|
| Final legal documents | Need the owner's and the adviser's decisions; review pack ready: `docs/legal/legal-review-pack.md` | Owner, legal adviser |
| Data retention, deletion and anonymisation | The retention periods and certificate handling are owner and legal decisions | Owner, legal adviser |
| Remaining security hardening | Tracked in the security register held outside the public repository; some items need owner-held accounts (Cloudflare, GitHub settings) | Owner |
| Company-domain admission with a real domain | Needs a domain with DNS control and Cloud Identity Free | Owner |
| YouTube connection 7-day check | Time-based: check after 23 Dec that the channel is still connected | Agent or owner |
| About, Contact, tutorials, photo rights, public claims | Owner content (`docs/legal/README.md`, `src/content/public-site.ts`) | Owner |
| Independent human security review (Q-7) | Must be a person outside the project | Owner |
| Production | Set up on 22 December 2026, not ready for real use. What blocks it: `docs/final-handover.md`, section 7 | Owner |

## 6. Limitations (current, by design or by plan)

- Staging is on the Supabase Free plan: no leaked-password check, no session time limits, no downloadable backups.
- Email goes through one Gmail account (application and Auth emails), limited to 150 application emails a day
  (0033) plus Supabase's Auth limit of 5 an hour. Delivery is tracked only to "accepted by Gmail".
- Synthetic test clips have no captions; the caption check of D39 needs a human for real videos.
- Since 26 December 2026 the 14 courses are public and open on staging (D47, D48).

## 7. Release procedure used

1. Pull request into `integration`; CI green (lint, build and unit; database; browser).
2. Merge with the owner-granted bypass (`gh pr merge N --merge --admin`).
3. Staging migration: the SQL taken from `git show upstream/integration:<path>`, applied in one transaction
   with its `supabase_migrations.schema_migrations` row, then read back. Rollback files in `supabase/rollbacks/`.
4. Promotion pull request `integration` → `feature/first-release`; Render deploys staging automatically.
5. Check the served bundle and the pages on staging.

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
| `docs/legal/legal-review-pack.md` | Issues in the provisional legal documents and questions for the legal adviser |
| `docs/security/` | Advisor exceptions and security notes |
| `docs/owner/` | Owner decision register and authorisation checklist |
| `docs/developer-handoff.md`, `docs/cm*-*.md`, `docs/staging-update-pack-*.md` | **History** (CM1–CM5 era); not current instructions |

**INTEGRATION-LOG.md:** no such file exists on any branch of the repository or of Franco's fork (checked 15 Dec).
Its role is covered by `docs/agent-handoff.md` (positions by date) and `docs/progress/` (run reports).
