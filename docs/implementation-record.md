# AQS implementation record

The single source of truth for the platform improvement (decision D46). Read this and `git log` before resuming.
Update it with every commit that changes a status. **Implemented** means the code exists. **Verified** names the evidence:
local (mocked API), sandbox (throwaway PostgreSQL), CI, staging. Nothing is called complete on "implemented" alone.

## 1. Objective and scope
One complete, coherent improvement of the whole platform: interface and design system, navigation, course creation,
administration, backend and page loading, course content and names. One completion standard (section 7).
Out of scope: legal documents, new courses, new roles, production changes, paid services.

Working rule (owner, 25 December 2026): one continuous implementation, no approval stop after each stage. The owner is asked
only when scope materially changes, important existing functionality would be removed or changed, owner-only access or
approval is needed, or there is a significant business decision. Pushes, merges, hosted migrations and function deploys,
staging data and production still need the owner's named approval; they are collected into as few requests as possible.

## 2. What must keep working
| Who | Capabilities |
|---|---|
| Visitor | Landing, catalog and course page, featured public courses, get started, request a workspace (documents, checks), verify a certificate, help, about, contact, legal pages |
| Account | Google and email/password sign-in and sign-up, password reset, invitations (Google or email for learners, Google for staff), company-domain admission, profile name |
| Learner | Home, my courses (sort, filter), find courses, enroll in open courses, readings with files, private and YouTube video with captions and resume, progress, quizzes with attempt limits and explanations, completion page, certificates and download |
| Instructor | Courses assigned to them: modules, lessons, reorder, quizzes, files, thumbnail, video upload, captions and confirmation, preview, publish checklist, propose, withdraw, corrections, clone; learners and quiz results |
| Organization Admin | Everything above for the organization, plus approve or decline, archive, tagline, course staff, assign courses with due dates, members and roles, suspend, lift, remove, invitations and email status, domains (pause), certificate templates, profile |
| Platform Admin | Organizations (create, activate, suspend), Organization Admin invitations, workspace requests, platform courses, approval of other organizations' courses (outline only), video reviews, YouTube connection, reports, audited support lookup |
| System | Row-level access rules, audit logs, email queue and webhook, certificate generation, retention job, upload checks |

The live browser suite (`e2e-live`, 54 files) and the database suite are the regression check for this table.

## 3. Decisions and reasons
| Decision | Reason |
|---|---|
| Improve, do not rebuild | Access rules, publishing rules and data model are tested and sound; the problems are in the interface code, loading and content |
| Keep React, Supabase, Render, CSS Modules with tokens | Replacing them adds risk and work without solving a found problem |
| Start from branch `redesign/foundation` | The owner likes the direction of Figma page 12; the branch is tested |
| Category, level, duration and outcomes become course fields | They are typed into the summary text today, so they cannot be filtered or kept consistent |
| Leave the large, tested database functions and the foreign keys without an index alone | Of 172 public functions only `set_lesson_youtube` (superseded) has no caller; the tables are tiny; a rewrite would risk the access rules for no measured gain |
| Keep the design-preview pages for now | They hold about 500 tests, some for shared public pages. Real pages no longer depend on them, so they can go later in one step |
| Migrations 0046 to 0048 go to staging before the frontend | The new pages read the 0046 fields; the current frontend ignores them |

## 4. Audit findings
| # | Finding | Evidence (25 December 2026) | Status |
|---|---|---|---|
| A1 | 58 files, about 10,300 lines, serve only the design preview; 33 real pages borrow styles from preview pages | import graph of `src` | Real pages own their styles; six unused files removed; preview pages kept (section 3) |
| A2 | About 100 hand-set font sizes and more than 10 screen-width rules outside the tokens | stylesheets used by the real app | Font sizes moved to tokens in rem; a few single-use screen widths remain |
| A3 | Pages took 0.3 to 2.1 s to settle on staging before the redesign: code, then profile, then data | timed on staging | Fewer request rounds on seven pages (for example Learners 5 to 3); not timed again on staging |
| A4 | Category, level and duration are text inside `courses.summary` | staging, 14 courses | Fields built (0046); not applied to staging |
| A5 | Stated durations of 2 h 45 min to 4 h 45 min against 2,186 to 6,530 words per course | staging | Times proposed in `content-and-names-package.md`; owner decision |
| A6 | 52 of 56 knowledge checks say "choose an option" and have none; 105 of 276 questions are unfinished sentences; answers are on the same page | staging | New knowledge-check page built; rewriting the stems needs a subject reader |
| A7 | Course text uses British spelling, the interface American | staging | Word list ready in the package; owner decision |
| A8 | Organizations are named "ZZ Test ..."; the 14 courses are visible to one organization only | staging | Rename built (0048); names and visibility are an owner decision |
| A9 | Drafts cannot be archived, so old demo courses stay in the lists | code and staging | Archiving a draft built (0046); archiving the 11 on staging needs approval |
| A10 | Three backup schemas on staging, one with personal data | staging | Owner decision |

## 5. Known defects carried over
Fixed by PR #167 (staging, 25 December): 1 file contents not checked, 2 blank display name, 3 internal codes in messages.
Built, not on staging: 5 the proposer never saw why a course was declined (0047).
Open: 8 an Organization Admin can reactivate a removed member with the old roles through the database (owner decision).

## 6. Progress
| Work | Implemented | Verified |
|---|---|---|
| One workspace frame, one organization menu, code fetched on pointing | Yes | Local: live suite 636 passed, 1 known Windows failure |
| Landing, home pages, course lists, Reports | Yes | Local, as above; preview suite 497 of 501, the other four after fixes |
| Sign-out race, keyboard focus after saving, lesson outline, captions wording | Yes | Local; sign-out 0 of 12 failures when slowed, 4 of 6 before |
| Course subject, level, time, outcomes; find by subject and level; archive a draft; knowledge checks one question at a time (0046) | Yes | Local and sandbox |
| Real pages own their styles; type sizes from tokens; one course list for both admin areas | Yes | Local: 120 of 126 page pictures identical, the other 6 are the two redesigned lists |
| Independent data asked for together | Yes | Local, counted requests; not timed on staging |
| The card's line editable; decline reason shown (0047); organization name (0048) | Yes | Local and sandbox |
| `integration` with PR #167 merged in | Yes | Local and sandbox |

**Evidence, 26 December 2026 (local and sandbox only; nothing on GitHub or staging):**
- Live browser suite before the merge: 650 passed, 5 failed, 1 did not run, 126 skipped. One failure is the known Windows problem
  (`live-phase-a:146`), which also stops the one that did not run. Two tests listed the read-only calls a page may make and needed
  `course_last_decline` added. Two in `live-legal` failed while two suites ran at once. The four files behind the last four pass
  when rerun on the merged code. The full suite has not been repeated since the merge; CI will do that.
- Design-preview suite before the merge: 500 of 501; the other one passes three times out of three alone.
- Merged code: unit 185, server functions 244, type check, lint, build and production-build check pass.
- Database, merged code: 50 files, 2,293 checks passed; three files hit known limits of the local set-up (`000`, `040`, `098`), so CI
  must confirm them. The rollbacks of 0048 to 0045 run in order.
- Figma page 12 matches the built screens, except G, which shows the normal menu where the lesson page uses the focus layout.

## 7. Complete means
All agreed work integrated; critical functions regression-tested; key journeys pass for each role; performance,
accessibility, security and responsive behaviour checked; staging evidence for every claim; defects and risks disclosed;
handover and production-readiness assessment written. Targets: main content within 2.5 s, response within 0.2 s, page
changes settled within 1 s, no known serious defects, no placeholder names, realistic durations.

## 8. Next actions
1. Owner approval for the staging release: `docs/staging-update-pack-6.md`.
2. Checks and page timings on staging, with sign-ins by the owner; then update sections 4 and 6 with staging evidence.
3. Owner decisions in `docs/content-and-names-package.md`; apply what is approved.
4. Final handover and production-readiness assessment. Owner-side items: protect the `production` branch, two tutorial videos,
   the three backup schemas on staging, testing by people who did not build it.
