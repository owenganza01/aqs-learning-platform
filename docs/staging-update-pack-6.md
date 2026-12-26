# Staging update pack 6 (platform redesign, decision D46: migrations 0046 to 0048 and the new frontend)

**Status:** prepared 26 December 2026 by Claude. **Run 25 December 2026, 23:27 to 23:37 UTC, with the owner's approval** (steps 0 to 3; results in `docs/implementation-record.md`, section 6).
**Target:** `aqs-staging` (ref `txpaszokduxewyojrnmq`) and the Render site `aqs-learning-staging`. Never production.
**Prerequisites:** staging history ends at 0045 (`20261225120000`, confirmed 26 December); the pull request into `integration`
is merged with all checks green.

## 1. What changes
| Item | Effect |
|---|---|
| 0046 course facts | New optional fields on courses (subject, level, time, outcomes), filled from each course's own text; drafts can be archived. No summary or lesson text changes |
| 0047 decline reason | One read-only function: the people who edit a course can read why it was last declined |
| 0048 rename organization | One audited function, Platform Admins only |
| Frontend | The redesign. No Edge Function, Auth, secret or storage change |

## 2. Order
**The migrations go first.** The new pages read the 0046 fields; deployed without them, course pages fail. The current frontend
ignores the new fields, so there is no gap in service.

0. Record the migration history, row counts of `courses` by status, and the definitions of `courses_guard`, `archive_course` and
   `clone_course` (0046 replaces them). Save them outside the database.
1. Apply 0046. Check: 14 published courses have a subject, level, time and outcomes; summaries and lesson texts are unchanged
   (checksum before and after); `set_course_facts` runs for signed-in people only; each test account sees the same courses as before.
2. Apply 0047, then 0048. Check who may run each function.
3. Merge the promotion into `feature/first-release`; Render deploys. Check that the served build is the new one.
4. Check on staging (section 4), then read the database error log.

## 3. Undo
Frontend first: revert the promotion merge, so Render serves the previous build. Then, in reverse order,
`supabase/rollbacks/0048_...`, `0047_...`, `0046_course_facts.rollback.sql`, each followed by removing its history row. 0046's
rollback stops if a draft has been archived since; it removes the new fields and anything typed into them.

## 4. Checks on staging
| # | Check | Covers |
|---|---|---|
| 1 | Signed out: landing, catalog, course page, sign-in at 1440, 820 and 390 px | Redesign, 0046 |
| 2 | Learner: home, find by subject and level, course, lesson, knowledge check, quiz warning, certificate page | Learner journey |
| 3 | Organization Admin: overview, courses, builder facts, members, invitations, certificates | One menu, 0046 |
| 4 | Instructor: own courses only; the line an admin sets is locked | Permissions |
| 5 | Platform Admin: overview, organizations, change a name and change it back, courses, reports | 0048 |
| 6 | Propose, decline with a reason, read it in the builder, propose again | 0047 |
| 7 | Time each page as before (0.3 to 2.1 s then) against the targets in the implementation record | Performance |
| 8 | Accessibility check on the same pages; database and browser errors | Quality |

## 5. Separate approvals
Staging data (times, names, visibility, archiving old drafts) is in `docs/content-and-names-package.md` and is not part of this pack.
