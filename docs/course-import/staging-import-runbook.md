# 14-course staging import — runbook

Status on 15 December 2026: **prepared and rehearsed; not run.** The staging import needs the owner's written approval first (brief "Complete the 14-Course Replacement", section 4).

The course content is not in this repository, because the repository is public. The final packages, the corrections file and the runner output are kept privately and given to the owner as a file.

## What gets imported

| | Count |
|---|---:|
| Courses (new drafts, platform-owned, public, open enrolment) | 14 |
| Modules (the approved 4 per course; no extra modules) | 56 |
| Lessons | 339 |
| — course lessons from the packages | 227 |
| — "About this course" (start of Module 1) | 14 |
| — module knowledge checks (self-check, not marked) | 56 |
| — "Practice activities" (written exercises and scenarios, not marked) | 14 |
| — "Resources and references" | 14 |
| — "Final assessment" (marked quiz) | 14 |
| Reading lessons with text | 325 |
| Final quizzes (80% pass, 3 attempts, no retake after a pass, answers shown after the final attempt) | 14 |
| Final questions, each with exactly one correct option | 220 |
| Answer options | 880 |
| Explanations (staff-only until the final attempt) | 220 |

The earlier review counted 70 modules because it added a separate "Final assessment" module to each course. The import now keeps each course's approved four modules and puts the closing lessons at the end of Module 4.

Not imported (no staff-only place exists for them yet): the marking guides for short answers and applied cases, scenario answer guides, Course 1 model answers, and the video scripts. They stay in the packages.

Categories: the database has no category field. Each course's category is the first item of its summary ("Category: … · Level: … · About … hours") and is repeated in "About this course". A real category field would need a migration and frontend work; it is not needed for the replacement.

## Tooling (`scripts/course-import/`)

| File | Purpose |
|---|---|
| `finalise.mjs` | Builds the final packages from the approved review package: corrects listed final-question stems (stops unless the old text matches exactly), rebuilds Course 1 from its full `course.md`, moves Course 1's correct options to balanced positions, writes `CHANGELOG.md`. |
| `normalize.mjs` | Turns one `course.json` into the exact plan the import writes; `validate()` lists every error (database limits, answer keys, repeats of knowledge checks, answer-position imbalance, assessor-only text in learner text). |
| `validate.mjs` | CLI summary of all packages; exits 1 on any error. |
| `sql.mjs` | The import SQL (shared by the sandbox test and the staging runner), per-course verification query, fingerprint query. |
| `sandbox-test.mjs` | pgTAP test: full import in the throwaway sandbox, counts, key security, existing data unchanged, duplicate run refused, two-person publication, learner enrolment, quiz submission and grading. |
| `stage-runner.mjs` | Writes the staging files (below) and, with `--rehearsal`, a sandbox test that runs the exact staging SQL. |

## Staging procedure (after approval only)

1. **Fingerprint before** — run `05-fingerprint.sql` (read-only). Compare with the fingerprint recorded at preparation time; any difference is investigated before going on.
2. **Backup** — run `01-backup.sql`: copies every public table into schema `aqs_backup_course_import`, locked to the database owner, then checks each copy (row count and MD5). Every line must show `identical = true`.
3. **Publish the encrypted payload** — push `payload.asc` (AES-256, GnuPG) to a temporary branch `tmp/course-import-payload` at path `course-import/payload.asc`. Note the commit SHA. The one-time key is never committed.
4. **Fetch** — run `02-fetch.sql` with `{{COMMIT}}`; note the request id.
5. **Import** — run `03-import.sql` with `{{REQUEST_ID}}`, `{{KEY}}` and `{{ACTOR}}` (a staging Platform Admin; proposed: the owner's account, so the second Platform Admin can approve publication). In one transaction it decrypts the payload, refuses it unless its SHA-256 matches, refuses if any target slug already exists, and creates the courses through the authoring functions as that Platform Admin. Any error writes nothing.
6. **Delete the temporary branch.**
7. **Verify** — `04-verify.sql` (per-course counts must equal the table above) and `05-fingerprint.sql` (every line identical to step 1).
8. **Check the pages** at desktop, tablet and phone widths as a Platform Admin (drafts are not visible to learners).

Learner checks (enrolment, quiz submission, grading, answer-key security on staging) need at least one course published, which is a separate approval: one Platform Admin requests publication and a different one approves it.

## Rollback

- **During the import:** automatic. The import is one transaction; any error leaves staging unchanged (sandbox evidence: a refused second run wrote nothing).
- **After a successful import (owner approval required):** `06-rollback.sql`. Courses are never deleted (database rule `private.courses_guard`), and the script does not try to get around that. For the 14 imported courses only, and only while each is still a plain draft with no enrolment, progress, attempt or certificate, it removes their content and renames them "ZZ Withdrawn import …" with `zz-withdrawn-` slugs, freeing the original slugs. Drafts are never visible to learners.
- **Backup:** schema `aqs_backup_course_import` keeps the pre-import copy of every public table. Existing records are never written by the import, so it is not expected to be needed. Drop the schema once the replacement is signed off.

## Evidence (15 December 2026)

- Repository: `validate.mjs` on the final packages: 14 packages, 0 errors.
- Sandbox: `sandbox-test.mjs`: 30/30 pass. `stage-runner.mjs --rehearsal`: 9/9 pass (the exact staging SQL: import, verify, fingerprint unchanged, rollback, fingerprint still unchanged).
- Repository: unit tests 11/11 for the tooling.
- Staging (read-only): 12 existing courses, 2 Platform Admins, 0 slug clashes, fingerprint of all 25 public tables recorded.
