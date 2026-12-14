# AGENTS.md — instructions for AI coding agents and contributors

The rules are in `CLAUDE.md` and the AQS Parallel Implementation & Integration Agreement.
Decisions are in `docs/decisions.md`. Order of authority: the owner's latest written decision,
`docs/decisions.md`, the approved plan, the agreement, `CLAUDE.md`, the handoff files, this file.
Any other agent configuration on a contributor's machine is superseded by these files.

- Branches: `p<N>/<topic>`, `be/…` and `ga/…` in the main repository, branched from a freshly
  fetched `integration` or the prompt branch. (Franco's `fe/…` fork branches ended on 7 December
  2026; Claude now works directly for Owen.)
- Franco's Claude owns remaining implementation and delivery under Owen's latest 9 Dec instruction.
  It may push implementation branches, open/update/merge PRs after required checks pass, and promote
  tested changes to `feature/first-release` for staging deployment.
- Staging migrations require a verified backup, tested rollback, reviewed diff and post-apply checks.
  Edge Functions, pg_cron/Vault and staging Auth/configuration are authorised within the approved scope.
- Do not bypass branch protection or required CI/reviews. Never force-push, rewrite history or delete
  another contributor's branch. Never work on `master`.
- No production changes, paid purchases/resources, legal commitments or migration 0032 / Cloudflare R2.
  Never expose secrets or real personal data; use synthetic staging data only.
- Pull requests use `.github/pull_request_template.md`. Owen owns product decisions and
  `docs/decisions.md`; do not ask him routine technical questions or repeat settled decisions.
