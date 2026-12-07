# AQS Learning Platform — agent instructions

Read first, every session: `docs/agent-handoff.md` (current position), then the parts of the
approved plan (P1–P22) and of the AQS Parallel Implementation & Integration Agreement that the
task touches. Order of authority: the owner's latest written decision, `docs/decisions.md`, the
approved plan, the agreement, this file, the handoff files, `AGENTS.md`.

## Who does what (owner decision, 1 December 2026)
- Owen: project owner, sole approver, the only person who merges; backend owner; the only author
  of migrations; owner of `docs/decisions.md`, backend and database documentation, runbooks and
  release checks; runs every hosted operation.
- Franco: frontend owner. Works from his fork and opens pull requests into the main repository.
  May propose text for Owen-owned documents; Owen approves it.
- Claude: Franco's frontend implementation assistant (implementation, investigation, reviews,
  troubleshooting). Claude writes no SQL, Edge Functions or `.github` changes for Franco and does
  not edit Owen-owned documents. In Franco's environment it may make local commits on his `fe/`
  branch when he asks; it never pushes, merges or deploys. Other work only when Owen authorises it.
- Backend owns `supabase/`, `scripts/db-sandbox/`, `tests/api/` and the generated types file.
  Frontend owns `src/`, `e2e/`, `e2e-live/`, `public/`. Shared files and documents: agreement A-12.
- No frontend work merges against a function, column or Edge Function that is not in an agreed
  contract note in `docs/contracts/`. Mock results never count as proof of backend behaviour.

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
- Branches: `p<N>/<topic>` (prompt branch, Owen), `be/p<N>-<topic>` and `ga/pr<k>-<topic>`
  (Owen), `fe/<prompt>-<topic>` on Franco's fork. Branch from a freshly fetched `integration`
  or the prompt branch. Explicit paths only (never `git add .` or `-A`).
- Never push to `integration`, `master` or `recovery/*`. Never force-push, rewrite history or
  delete a branch someone else uses.
- Every pull request uses `.github/pull_request_template.md` and needs CI fully green.

## Staging deployment protection
- `feature/first-release` deploys staging automatically. No push or merge into it without
  Owen's separate, explicit approval of that staging operation. Approval of the agreement, a
  commit, a pull request or a merge into `integration` is never permission to deploy.
- Never change branch targets, `.github` workflows, `render.yaml`, Render settings or GitHub
  repository settings (including branch protection) to get around this. Those changes need
  Owen's separate, explicit approval too.

## Hard rules (owner approval required for each)
- No migration applied to any hosted database; never run `supabase link`, `supabase db push`,
  `supabase config push` or `supabase functions deploy`. No hosted Auth, configuration or secret
  change; no Edge Function or Render deploy; no `.github` change. Prepare a runbook step instead.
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
(agreement A-38): Owen for backend work, Franco for frontend work. Claude writes the entry text
for its own contributions for Franco to record. Never change task IDs, wording, scope or order,
and never mark a task Complete: only Owen signs off.

## History
M1–M5 and CM1–CM5 are closed. Their records are in `docs/progress-report.md` and `docs/progress/`.
