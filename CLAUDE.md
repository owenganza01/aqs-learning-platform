# AQS Learning Platform — agent instructions

Read first, every session: `docs/technical-handover.md` (authoritative consolidated state, 15 December 2026),
then `docs/agent-handoff.md` (latest position), then the parts of the
approved plan (P1–P22) and of the AQS Parallel Implementation & Integration Agreement that the
task touches. Order of authority: the owner's latest written decision, `docs/decisions.md`, the
approved plan, the agreement, this file, the handoff files, `AGENTS.md`.

## Who does what (latest owner instruction, 9 December 2026)
- Owen is the project owner and sets product requirements. The remaining implementation and delivery
  are assigned to Franco and Franco's Claude.
- Franco's Claude makes routine technical and architectural decisions within the approved scope; commits
  and pushes implementation branches; opens, updates and merges PRs when CI and required checks pass;
  and completes authorised staging operations without seeking routine owner approval.
- This 9 December instruction supersedes the 7 December instruction that Franco was no longer involved,
  that only Owen merges, and that every hosted staging operation needs separate approval.
- Staging authority includes verified-backup migrations (with tested rollback), Edge Function deployments,
  pg_cron/Vault and staging Auth/configuration, synthetic test data, and free test infrastructure.
- No production changes, paid purchases/subscriptions/resources or legal commitments. Do not bypass branch
  protection, required reviews or CI.
- 15 December 2026 (owner): migration 0032 and Cloudflare R2 were approved for staging and applied there; the owner
  handed the remaining technical completion (implementation, staging infrastructure, video testing, regression,
  production-readiness preparation) to Franco's Claude. Production still needs the owner's explicit approval.
- Owen's Claude is no longer the implementation owner; it may provide independent review when requested.
- Owen retains ownership of product decisions and `docs/decisions.md`. Do not ask him routine technical
  questions or ask him to repeat settled decisions.
- Backend owns `supabase/`, `scripts/db-sandbox/`, `tests/api/` and the generated types file.
  Frontend owns `src/`, `e2e/`, `e2e-live/`, `public/`. Shared files and documents: agreement A-12.
- No frontend work merges against a function, column or Edge Function that is not in an agreed
  contract note in `docs/contracts/`. Mock results never count as proof of backend behaviour.

## Current product decisions (check `docs/decisions.md` for the full record)
- Sign-in (D42 final, 7 December 2026, amended 15 December 2026): Google and email with a password.
  Apple and Facebook are permanently excluded; LinkedIn was removed. Staff invitations and company-domain admission stay
  Google-only.
- Roles: Platform Admin, Organization Admin, Instructor, Learner. Each client organisation has an
  isolated workspace; the database and RLS are the security boundary.
- Video: AQS owns one YouTube channel; approved organisation videos are uploaded Unlisted to it.
  Cloudflare R2 is private, temporary storage (migration 0032, applied on staging 15 December 2026).
- Email: Gmail SMTP for development and staging (owner decision, 7 December 2026).

## Stack and layout
React 19 + TypeScript + Vite (`src/`, live app in `src/live/`), Supabase (Postgres, RLS, Auth,
Storage, Edge Functions in `supabase/functions/`), Render static site (`render.yaml`).
Migrations: `supabase/migrations/`. Tests: `supabase/tests/database/` (pgTAP), function tests,
`e2e/` (previews), `e2e-live/` (live mode, mocked API), `tests/unit/`, `tests/api/`.

## Commands
- `npm run lint` · `npm run build` · `npm run check:build`
- `npm run test:db` (throwaway PostgreSQL 16 sandbox; never a real database; non-root user)
- `bash scripts/db-sandbox/rollback-check.sh` · `npm run test:functions` · `npm run check:functions`
- `npm run test:unit` · `npm run test:e2e` · `npm run test:e2e:live`
- Report counts (passed/failed), not full logs.

## Git
- Branches: `p<N>/<topic>` (prompt branch), `be/p<N>-<topic>` and `ga/pr<k>-<topic>` in the main
  repository (`fe/<prompt>-<topic>` on Franco's fork until 7 December 2026). Branch from a freshly fetched `integration`
  or the prompt branch. Explicit paths only (never `git add .` or `-A`).
- Never push to `integration`, `master` or `recovery/*`. Never force-push, rewrite history or
  delete a branch someone else uses.
- Every pull request uses `.github/pull_request_template.md` and needs CI fully green.

## Staging deployment authority
- `feature/first-release` deploys staging automatically. Franco's Claude may promote tested,
  CI-green integration changes to this staging branch and deploy the approved application to staging.
- Staging migrations require a verified backup, a tested rollback, a reviewed migration diff and
  post-apply verification. Edge Function, scheduler, Vault and Auth/configuration changes are in scope.
- Do not change branch protection, bypass required checks, or weaken CI/security controls to force a deploy.

## Hard rules
- No production database, Auth, configuration, secrets or deployments. No paid purchases/subscriptions,
  paid resources or legal commitments.
- Never print or expose secret values, tokens, invitation links or personal data. Use secure secret fields
  and existing approved staging credentials; do not put secrets in chat, source, logs or docs.
- Staging (`aqs-staging`): synthetic "ZZ Test" data only, and only after a verified backup.
  Never touch the legacy project `eeoofujuouquhnxkpffs` or the owner's local containers
  (`supabase_db_aqs-platform`, `aqs-postgres`, `aqs-migration-rehearsal-20261029`). Never start
  Docker Desktop.
- Never handle Google credentials; never print tokens, invitation links, keys or personal data.
- Never commit `.claude/settings.local.json` or `docs/archive/`.
- The database is the security boundary (D21, D27). Do not rebuild working features. Never
  delete, skip or weaken a test. Applied migrations are never edited (T1).
- The plan is locked: no task is added, removed, split, combined, reordered or redefined without
  Owen's written approval. Write a deviation and continue other work.

## Evidence language
Label results as repository, sandbox, mocked, staging or production evidence. "Reported" is never
"verified". A task is complete only under the plan's definition of done.

## Tracking
Record progress in the AQS Task List (working detail) on Google Drive as the work happens
(agreement A-38). Owen records it; Claude writes the entry text for its own contributions. Never change task IDs, wording, scope or order,
and never mark a task Complete: only Owen signs off.

## History
M1–M5 and CM1–CM5 are closed. Their records are in `docs/progress-report.md` and `docs/progress/`.
