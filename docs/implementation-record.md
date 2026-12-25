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

## 4. Audit findings
| # | Finding | Evidence (25 December 2026) | Status |
|---|---|---|---|
| A1 | 58 files, about 10,300 lines, serve only the design preview; 33 real pages borrow styles from preview pages | import graph of `src` | Open |
| A2 | About 100 hand-set font sizes and more than 10 screen-width rules outside the tokens | stylesheets used by the real app | Open |
| A3 | Pages took 0.3 to 2.1 s to settle on staging before the redesign: code, then profile, then data | timed on staging | Part fixed, local; not timed again |
| A4 | Category, level and duration are text inside `courses.summary` | staging, 14 courses | Open |
| A5 | Stated durations of 2 h 45 min to 4 h 45 min against 2,186 to 6,530 words per course | staging | Open |
| A6 | 52 of 56 knowledge checks say "choose an option" and have none; 105 of 276 questions are unfinished sentences; answers are on the same page | staging | Open |
| A7 | Course text uses British spelling, the interface American | staging | Open |
| A8 | Organizations are named "ZZ Test ..."; the 14 courses are visible to one organization only | staging | Owner decision |
| A9 | Drafts cannot be archived, so old demo courses stay in the lists | code and staging | Open |
| A10 | Three backup schemas on staging, one with personal data | staging | Owner decision |

## 5. Known defects carried over
1 file contents not checked, 2 blank display name, 3 multi-part codes in messages: proposed in PR #167, which conflicts and needs
its migration renumbered. 5 the proposer never sees why a course was declined. 8 an Organization Admin can reactivate a
removed member with the old roles through the database (owner decision).

## 6. Progress
| Work | Implemented | Verified |
|---|---|---|
| One workspace frame, one organization menu, code fetched on pointing | Yes | Local: live suite 636 passed, 1 known Windows failure |
| Landing, home pages, course lists, Reports | Yes | Local, as above; preview suite 497 of 501, the other four after fixes |
| Sign-out race, keyboard focus after saving, lesson outline, captions wording | Yes | Local; sign-out 0 of 12 failures when slowed, 4 of 6 before |

## 7. Complete means
All agreed work integrated; critical functions regression-tested; key journeys pass for each role; performance,
accessibility, security and responsive behaviour checked; staging evidence for every claim; defects and risks disclosed;
handover and production-readiness assessment written. Targets: main content within 2.5 s, response within 0.2 s, page
changes settled within 1 s, no known serious defects, no placeholder names, realistic durations.

## 8. Next actions
1. Finish the audit page by page and function by function (section 4).
2. Course fields and draft archiving: design in Figma, migration with rollback, sandbox tests.
3. Then the learner journey, course creation, administration, clean-up, regression, release package.
