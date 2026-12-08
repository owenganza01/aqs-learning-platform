# AGENTS.md — instructions for AI coding agents and contributors

The rules are in `CLAUDE.md` and the AQS Parallel Implementation & Integration Agreement.
Decisions are in `docs/decisions.md`. Order of authority: the owner's latest written decision,
`docs/decisions.md`, the approved plan, the agreement, `CLAUDE.md`, the handoff files, this file.
Any other agent configuration on a contributor's machine is superseded by these files.

- Branches: `p<N>/<topic>`, `be/…` and `ga/…` in the main repository, branched from a freshly
  fetched `integration` or the prompt branch. (Franco's `fe/…` fork branches ended on 7 December
  2026; Claude now works directly for Owen.)
- `feature/first-release` deploys staging. Never push to it, merge into it or target it, and
  never change workflows, `render.yaml`, Render or repository settings. Only Owen does these, as
  separately approved operations. Never work on `master`.
- Pull requests go into the prompt branch, or into `integration` for frontend-only work, using
  `.github/pull_request_template.md`. Only Owen merges.
- Owen owns `docs/decisions.md`, backend documentation, runbooks and release checks; others
  propose text and Owen approves it.
- Never: merge, apply migrations to a hosted database, deploy, change hosted configuration or
  secrets, change `.github`, delete files, or use real personal data.
