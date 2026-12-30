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
| A3 | Pages took 0.3 to 2.1 s to settle on staging before the redesign: code, then profile, then data | timed on staging | Fewer request rounds on seven pages (for example Learners 5 to 3); timed again on staging: five pages faster, the others about the same or slower (section 6) |
| A4 | Category, level and duration are text inside `courses.summary` | staging, 14 courses | Fields built (0046) and on staging |
| A5 | Stated durations of 2 h 45 min to 4 h 45 min against 2,186 to 6,530 words per course | staging | Times proposed in `content-and-names-package.md`; owner decision |
| A6 | 52 of 56 knowledge checks say "choose an option" and have none; 105 of 276 questions are unfinished sentences; answers are on the same page | staging | New knowledge-check page built; rewriting the stems needs a subject reader |
| A7 | Course text uses British spelling, the interface American | staging | Word list ready in the package; owner decision |
| A8 | Organizations are named "ZZ Test ..."; the 14 courses are visible to one organization only | staging | Rename built (0048); names and visibility are an owner decision |
| A9 | Drafts cannot be archived, so old demo courses stay in the lists | code and staging | Archiving a draft built (0046); archiving the 11 on staging needs approval |
| A10 | Three backup schemas on staging, one with personal data | staging | Owner decision |

## 5. Known defects carried over
Fixed by PR #167 (staging, 25 December): 1 file contents not checked, 2 blank display name, 3 internal codes in messages.
Fixed on staging: 5 the proposer never saw why a course was declined (0047).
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

**Staging release, 25 December 2026 (UTC):**
- PR #176 into `integration` and #177 into `feature/first-release`, 16 of 16 checks each, review bypassed with the owner's approval
  for those two only. New build live 23:37 UTC. CI passed the full browser and database suites on the merged code.
- 0046, 0047 and 0048 applied to `aqs-staging` before the frontend. All seven functions match the merged code; the 14 published
  courses have subject, level, time and outcomes; titles, summaries, short lines and lesson text unchanged (checksums); each of the
  8 accounts and a visitor see the same courses, modules, lessons and lesson texts as before. 0046's rollback restores the previous
  functions exactly (fingerprints compared before applying).
- Public pages, signed out, at 1440, 820 and 390 px: 13 pages and the not-found page, no page errors, sideways scroll or accessibility violations.
- 20 pages as a Platform Admin who is also an Organization Admin: no errors; Test Org B refused.
- Real saves: an organization renamed and renamed back, both audited; the reason for a declined course shown in the builder.
- Not checked on staging: learner-only and instructor-only accounts, a knowledge check, archiving a draft, saving course facts.

**Speed on staging, same account and script, two rounds before and two after (first visit, ms until the page settles):**

| Page | Before | After |
|---|---|---|
| Learners | 3,058 / 2,097 | 1,752 / 1,316 |
| Platform courses | 1,658 / 1,074 | 463 / 365 |
| Learner home | 1,451 / 933 | 1,044 / 874 |
| Find courses | 1,039 / 611 | 488 / 533 |
| Members | 979 / 442 | 326 / 341 |
| Organization overview | 1,348 / 1,227 | 1,692 / 940 |
| Organization courses | not measured / 1,059 | 1,225 / 1,459 |
| Platform overview (now shows more) | 644 / 1,000 | 1,280 / 670 |
| Organizations | 348 / 515 | 597 / 629 |
| Reports | 339 / 404 | 331 / 457 |

Each trip to the database takes about 0.3 s from the test computer, so pages that make three or four trips in a row miss the 1 s
target. Main content on public pages (home, courses, sign-in; desktop and phone; 4 loads each) mostly appears in 0.7 to 2.2 s, but
single loads took up to 5.7 s, and the home page on desktop is no faster than before (0.7 to 2.2 s after, 0.7 to 1.6 s before).
Follow-ups on `redesign/follow-ups` (local; 495 affected live tests pass; each new test fails on the old code): course lists no longer
ask who proposed each course, which removes one trip; the page no longer jumps 48 px while loading; the course outline stays inside
its card at 1024 px.

**Follow-ups on staging, 26 December 2026 (UTC):** PR #178 into `integration` and #179 into `feature/first-release`, 16 of 16 checks
each, review bypassed with the owner's approval for those two only; build live by 00:35 UTC; no database change.

First visit, ms until the page settles, three loads just before and three just after, same account:

| Page | Before | After | Middle value |
|---|---|---|---|
| Organization courses | 2,265 / 1,139 / 1,201 | 741 / 652 / 642 | 1,201 to 652 |
| Organization overview | 909 / 1,223 / 806 | 1,884 / 675 / 515 | 909 to 675 |
| Learners | 1,204 / 1,230 / 1,230 | 1,246 / 920 / 909 | 1,230 to 920 |
| Learner home | 920 / 996 / 1,342 | 1,861 / 921 / 916 | 996 to 921 |
| Platform courses (unchanged by this work) | 743 / 657 / 634 | 1,366 / 632 / 655 | 657 to 655 |
| Platform overview (unchanged by this work) | 346 / 378 / 440 | 464 / 531 / 339 | 378 to 464 |

- Courses, overview and Learners each make one request less. Every middle value is now under 1 s; single loads still go over, mostly
  in the first round after the deploy.
- **Method corrected:** the script now waits 1.8 s, not 0.7 s, before calling a page settled. The old wait could stop early on a slow
  response, so the 25 December table may understate some pages; do not compare the two tables. One Learners load after the release
  took longer than even 1.8 s to answer; it was repeated with a 4 s wait (the 909 above).
- Public pages, main content, 4 loads each: home 0.7 to 1.7 s, courses 1.0 to 1.5 s, on desktop and phone. Sign-in 1.0 to 5.5 s over
  17 loads, 6 of them over 2 s: in the slow loads examined, several code files arrive late together (1.8 to 2.7 s instead of about 0.4 s),
  so the wait is in delivery. Whether that is this connection or the host is not known.
- Movement while loading is 0 on all three pages (was 0.067 on desktop and 0.114 on phones for courses and sign-in).
- Course outline at 1024 px stays inside its card with the long status. No database errors since 00:00 UTC.

**Learner-only account on staging, 26 December 2026 (ZZ Test Learner, real data):**
- 11 learner pages at 1280 and 390 px, and the quiz at 1280 px: no page errors, failed requests or sideways scroll. Teaching (Org B), members (Org A) and
  platform administration refused.
- All four module knowledge checks of one course: 16 suggested answers closed at first, each opens on request; nothing is saved.
- One lesson marked as done: saved, kept after a reload, shown as Completed in the outline, and "Continue" moves to lesson 2. This
  stays on the test account.
- Final quiz: submitting with blanks and leaving with answers both ask first; the answer is kept on "Stay". No attempt used.
- Course finished with the owner's approval, all through the pages: 27 of 27 lessons, quiz 100% on the first attempt, enrollment
  completed at 01:22 UTC. Certificate issued by the 01:30 run and its email accepted for delivery two seconds later (arrival in the
  inbox not checked). The Download button returns a PDF (95,722 bytes; its pages were not opened); the public checker accepts the
  real ID and refuses a made-up one. The answers came from the test database's answer key.
- Certificates are prepared every 15 minutes and emails sent every 5, so a certificate can take up to about 15 minutes.
- No database errors from the pages.
- Found and fixed locally on `redesign/learner-wording` (110 learner tests pass; the new checks fail on the old code): a gap
  before a full stop on the completion page; the home page
  offered "More courses open to you" and cards said "Assigned by your organization" for courses the person had not been given and
  cannot start; the pass mark and attempt limit were not shown before the first answer.
- Those fixes are on staging: PR #180 into `integration` and #181 into `feature/first-release`, 16 of 16 checks each, review bypassed
  with the owner's approval for those two only; build live by 01:55 UTC. Checked there as ZZ Test Learner: course cards and home with
  real data; the quiz's first question and the completion sentence with simulated answers from the server, because this account has
  finished the course. Nothing saved; no database errors.
- **Instructor without admin rights, on staging (ZZ Test Learner in ZZ Test Org A, 26 December 2026, 02:02-02:07 UTC):** 20 addresses at
  1280 and 390 px, no page errors and no sideways scrolling. Organization admin, Platform Admin and Org B pages refused; other
  people's drafts not found. In the database, rolled back: no other course, draft text, member, invitation, enrolment or attempt can be
  read; adding to or proposing another's draft, listing members, renaming the organization and granting a role are all refused (42501).
  Built "ZZ Test instructor course" through the real pages (reading, one-question quiz, details, facts) and proposed it. Saved as
  entered; locked afterwards on the page and in the database; the instructor can't approve it. No unexpected database errors and no
  failed requests. All eight teaching pages repeated at 390 px with the course present.
  After approval (02:11 UTC): the Learners page shows the assigned learner by name with progress and no email address; search and
  "Overdue only" work; dashboard and list figures are right; the published course is locked, with cloning and corrections offered but not
  assigning or archiving, which the database also refuses. Learners page repeated at 390 px. No failed requests, no page errors.
  Not covered: files and video as this role, withdrawing the proposal, sending a correction or cloning.
- Found there and fixed: a published lesson said corrections were "below"; they are on
  the Publish tab. New test fails on the old wording; the other 64 tests in the two related files pass.
- **Test set-up undone (02:18 UTC):** "ZZ Test instructor course" is archived and ZZ Test Learner is a learner only in both ZZ
  organizations; both changes are in the audit log. The former instructor can no longer read the course or its lessons. Owen Ganza's
  enrolment in the archived course stays (read-only). The course-staff row also stays, so giving that account the instructor role again
  would give this course back; the role is what grants access.
- The correction wording is on staging: PRs #182 and #183, 16 of 16 checks each, review bypassed with the owner's approval for those two
  only; build live by 02:40 UTC. Checked there with an archived course presented as published in one browser tab, nothing saved.
- **Content on staging (D47), 02:22-02:23 UTC, through the real pages:** three organizations renamed and four old drafts archived, all
  audited. Every account that can see an organization reads the new names. Not done: course times and five drafts of the former Org B,
  which need its own admin; the 14 public courses, which the database refuses (`docs/content-and-names-package.md`, 5).
- Found while doing it and fixed: after a rename, an admin who belongs to that organization saw the old name until a reload; archiving a
  draft asked once more for its publishing checklist, which the database refused (nothing showed on screen).
- **Opening a published course to everyone (D48, 0049) is on staging:** PRs #184 and #185, 16 of 16 checks each, review bypassed with the
  owner's approval for those two only. 0049 applied at about 03:06 UTC, before the frontend; both functions match the merged code. Tried
  on all 14 published courses as every account, each attempt undone: only the three admins of the owning organization may open them, all
  14 meet the public rules, and outsiders then see 14. The control works on the live build with simulated answers. No errors in the log.
  Rollback proven locally: the schema returns exactly.
- **All 14 courses opened on staging, 03:18-03:20 UTC**, times set and the last five old drafts archived, by the organization's admin through
  the real pages; 33 audit entries, no email, no errors. Checked as all 8 accounts (each sees and can start 14; undone) and as a visitor:
  14 outlines, no lesson text. Public pages at 1280 and 390 px: no errors, overflow or axe findings.
- Found there and fixed, each with a test that fails on the old code: the course list
  said the corporate courses "aren't listed here"; the home page's cards still showed the old "About 4 hours 45 minutes" summaries.
- Those two fixes are on staging: PRs #186 and #187, 16 of 16 checks each, review bypassed with the owner's approval for those two only;
  build `index-D7Lbo-xu.js` live by 03:45 UTC. Signed out at 1440, 820 and 390 px: both pages show the new text and times, 14 courses are
  listed (12 on the first page), no page errors, sideways scroll or axe findings; no database errors from the pages.
- **Course search (26 December 2026):** it looked at titles only. It now also looks in the short line, the summary
  and the lesson titles. Descriptions alone were not enough: "phishing" and "email" appear only in lesson titles (and outcomes). No migration or
  permission change: the request names only columns a visitor may already read. Three tests fail on the old code. Unit 188; live course-list
  files 241 passed, 1 known Windows failure, 126 optional skipped. The build was also run signed out against staging's data: phishing 1, email 2, fraud 1,
  recruitment 1, complaint 1, scam 0; about as fast as the plain list; about 50 ms in the database for a signed-in learner.
  Limits: words are matched as typed, side by side ("scam emails" finds nothing); learning outcomes are not searched; results are A to Z.
- Course search is on staging: PRs #189 and #190, 16 of 16 checks each, review bypassed with the owner's approval for those two only; build
  `index-wYPPy3l3.js` live by 04:41 UTC. Signed out at 1280 and 390 px: the same results as above, no page errors, axe findings or sideways
  scroll. Signed in: "phishing" finds the one course. No database errors. Seen there, not fixed: the course list ignores the time the sign-in
  state takes to load, so a signed-in person first sees the visitors' version.
- **Search refinements (26 December 2026):** the owner asked for three fixes before testers start.
  1. *Word order:* each word is looked for on its own and all must be found, so every earlier match is still found. Punctuation around a word
     is ignored; at most eight words are used. No migration or permission change.
  2. *Results out of sight:* the search box and results sit below the tutorial cards for visitors. The tutorials stay first (client request,
     11 November); when a search starts and its results would begin in the lower half of the screen, the search box moves to the top. On
     phones Subject and Level now share a row. At 390 px the first result starts at 304 px of 844; before, 676 px, behind the keyboard.
  3. *Visitors' version shown to a signed-in person:* it appeared while an expired sign-in was being renewed, on the course list and also on
     course pages. Both now show the loading placeholder until it is known who is there, and nothing is asked for as a visitor first.
  Evidence (repository, mocked API): the new tests fail on the old code. Unit 191; full live suite 676 passed, 1 known Windows failure (1 more
  not run because of it), 126 optional skipped; full preview suite 501; lint, types, build and build check pass. Run locally, signed out,
  against staging's courses at 1280, 820, 390 and 320 px: "cyber awareness" 1, "awareness, cyber" 1, "health safety" 2, "scam" 0; no errors,
  axe findings or sideways scroll. Not checked: a real phone with its keyboard, and CI.
- The search refinements are on staging: PRs #191 and #192, 16 of 16 checks each, review bypassed with the owner's approval for those two only;
  build `index-CxSGlXm4.js` live by 10:05 UTC. Signed out at 1280, 820, 390 and 320 px: the results listed above, first result at 304 px of
  844 on a phone, no page errors, axe findings or sideways scroll. The visitors' version never appeared on the course list or a course page
  when an expired sign-in was replayed against the live build (simulated answers, nothing reached the database). Signed in as Owen Ganza:
  "awareness cyber" finds the one course. No database errors. Production unchanged. Still not checked: a real phone with its keyboard open.
- **Production release package (26 December 2026, nothing run):** `docs/production-release-package.md` holds the order, checks and way back for bringing production
  from 0039 and `d70ccff` to 0049 and `03780e7`; opening to real people is a separate part. Rehearsed on a local PostgreSQL 17: 41 files, then ten,
  undone and applied again, with identical structure. Its counts at 0039 equal those recorded for production on 22 December; its signature at 0049
  equals staging's (`scripts/release/database-signature.sql`, read only). Then, with the owner's approval, production was read (26 December, about 10:13 UTC): its
  signature equals the local copy at 0039, it holds no accounts, organizations or courses, email sign-up is on and Google sign-in is off. Nothing changed.
- **Production updated (26 December 2026, owner approved Part A):** migrations 0040 to 0049, two functions and #193 (`92dc9e1`) are live; structure and checksums equal
  staging's. Sign-ups are off and `production` is protected. Empty and not open. Evidence and open items: `docs/production-results-2026-12-26.md`.
- **Production sign-in and email set up (26 December 2026, owner with Claude):** Google sign-in, two Platform Admins, Gmail sending, and the email and certificate jobs.
  A sign-in email reached an inbox; AQS's own emails are untested. The request form stays closed until launch. Guide: `docs/runbooks/production-sign-in-setup.md`.
- **Tester guide rehearsed, tasks 1 to 7 (26 December 2026, staging, test data):** a new account "ZZ Tester 1" was created, confirmed, invited to Larkfield Foods as a
  Learner (email accepted after about three minutes) and joined; it then enrolled itself in the cybersecurity course, finished module 1 (6 of 24 lessons), came
  back through a new tab to lesson 7 and saw its progress. No API or database errors. **Task 6 works too:** made an Instructor, the same account created "Tester 1: Tidy desks" (one reading, a two-question
  quiz) and proposed it at 13:32 UTC; it waits for approval. Fixed there: a new question began with the text "New question" and no answers, and an unsaved question did
  not say so.
  **Task 7 works, but a tester would probably have failed it:** as kevin john (Organization Admin) the course was approved, assigned to ZZ Test Learner (due 1 January
  2027) and looked up. Fixed there: Learners offered no way to assign and told the admin that "an Organization Admin assigns the course"; the form was the last card of
  the Details tab; a learner who had not begun was shown as "In progress"; on an ordinary laptop (1,280 px) the Members list broke names and addresses every few
  letters. Assigning sends no email (no change made; a product decision). Cleaned up: the course is archived and ZZ Tester 1 is a Learner only. No errors in the logs. Found, and fixed on `fix/rehearsal-findings`:
  nothing linked to the certificate check, so task 5 could not be done; "Next lesson" was the bright button although only "Mark as done" records a lesson, so a
  learner could read a whole course at 0%; Home asked learners to start an archived course; the home page asked signed-in people to sign in; a search without
  results was a dead end; the message after confirming an address began with what failed; an empty course tab said "No courses match". New tests:
  `e2e-live/live-rehearsal-findings.spec.ts`. The guide is corrected. Full live browser suite on this computer, repeated after the task 6 and 7 fixes: 690 passed, 126 skipped, and only the known Windows-only one failed (`live-phase-a`; it passes in CI). Left as it is: "scam" finds nothing, and the old times in lesson 1 (course text).
- **The rehearsal fixes are on staging** (26 December 2026, 15:08 UTC, build `index-CMITWgfo.js`): PRs #195 and #196, 16 of 16 checks each, review bypassed with the owner's
  approval for those two only. No database change; production unchanged. Seen on staging, signed out at 390 and 1,280 px: the certificate check from the footer and Help,
  "Show all courses", the confirmation message, no page errors and no automated accessibility findings on the home and Help pages. Signed in as kevin john: "Go to my workspace",
  "Not started", readable names in Members, "No courses here". No 4xx, 5xx or database errors in the logs since the release. Then as Owen Ganza (15:20 to 15:25 UTC,
  1,280 px): "Assign learners" on the Learners page and the Publish tab opens the form with "Member" focused (nobody was assigned); an archived course shows "Closed" and isn't
  counted as unfinished; "Mark as done" is the bright button, then "Next lesson" (0% to 4%); "Create quiz" is the bright button, a new question starts blank with two answers,
  shows "Not saved yet." and what is missing, and is still there after a reload. No 4xx, 5xx or database errors; no email sent.
- **Three fixes the owner asked for (26 December 2026); live on staging (PRs #198, #199, migration 0050, `media-url`), not on production:**
  - *Show password.* Every password box (sign-in, sign-up twice, new password twice) has an eye button. Hidden by default, one per box, hidden again when the form is
    sent. It was missing by oversight, not by a decision. `PasswordField`; `e2e-live/live-show-password.spec.ts`.
  - *Removed members (C2).* Migration 0050: `set_membership_status` refuses to change a removed membership, for Organization Admins and Platform Admins, including to
    "suspended" (which could then be lifted). The way back is a new invitation with the invited role only. Test `420` fails 7 checks on the old rule and passes all 15 with
    0050; the rollback restores the catalogue exactly.
  - *Course files.* `media-url` reads a course file's stored type and first 8,192 bytes before it gives a link, and refuses a file that is not what its name says. Chosen over
    a check at upload because it is the one place every file is opened through, it also covers files already stored, and it needs no migration. A mislabelled file can still be
    stored, but nobody gets a link to it here (course staff can still read their own course's objects through Storage). It checks the kind of file; it is not a virus scan. The rules are shared by page and server (`supabase/functions/_shared/file-types.ts`). The three files on staging are text files with matching types; production has none.
  - *Evidence on this computer:* previews 501 passed; live browser suite 703 passed, 126 skipped, two failures: the sign-in keyboard order (the eye button is a new stop; the test now
    expects it and passes) and the known Windows-only one in `live-phase-a`. Functions 252, unit 191. Database: 2,345 checks passed; three files that cannot run fully on Windows wait for CI, as before.
  - *CI evidence:* 16 of 16 checks on both pull requests; database 2,428 checks, with the 0050 rollback; functions 252, unit 191.
  - *Staging evidence (26 December 2026, 16:50 to 17:05 UTC).* 0050 applied in one transaction with its history row; only `set_membership_status` changed and its privileges did not.
    Calls as a Platform Admin and as an Organization Admin to make the one removed member active or suspended were refused, and the row stayed "removed". `media-url` version 18, sent
    from files identical to the repository. As course staff: a real 20 KB PDF opened (so Storage answers the partial read); a file stored as `.pdf` with a program's first bytes, sent
    around the page's own check, was refused (409, no link) for preview and download, with the reason on the page. Password button: `/sign-in` and both boxes on `/sign-up`
    seen at 390 and 1,280 px, 44 by 44 px, no page errors. No failed requests or database errors in the logs after the release, apart from the refusals above.
  - *Not seen on staging:* the button on the new-password page (it needs a reset link) and the refusal as a learner sees it. CI covers both with simulated data.
  - *Left on staging:* `zz-real.pdf` and `zz-disguised.pdf` (harmless bytes) in the draft course "ZZ Quiz form check".
  - *Way back:* the 0050 rollback file and its history row; `media-url` from `03df1ec`; the web app from `328468c`.
- **Course building and administration are redesigned (D49; 26 December 2026) and live on staging (PRs #201, #202, migration 0051), not on production.** The owner asked for complicated pages to
  be redesigned from research, not only simplified. Research, comparison, design and a "nothing may be lost" table for each: `docs/redesign/course-workspace.md`,
  `docs/redesign/administration.md`. Every page and what is left: `docs/redesign/pages.md`.
  - *Course building (phase 4).* One full-width workspace with Content, Course page, Access and people, Review and publish; quizzes edited in place; one save bar; lessons can be
    dragged or moved by menu, also to another module (migration 0051, with rollback; needed before the page is released).
  - *Administration (phase 5).* People (members, invitations and email domains in one place), Certificates with a page for each design, the AQS organization page, workspace
    requests and video reviews with the decision beside the evidence, and Learners. No database change.
  - *Faults found on the way and fixed:* a row's menu closed at once on phones; a one-time invitation link disappeared when another action ran; a question typed to an applicant was
    lost when the review started; the course areas could not all be reached on a phone.
  - *Evidence on this computer, with simulated data:* live browser suite 774 passed, 144 skipped (picture scripts), 4 failed: three were old wording or a tab choice, corrected and passing;
    the fourth is the known Windows-only one in `live-phase-a`. Previews 501 of 501 (two needed a repeat: another test run had cleared their temporary files). Unit 204, functions 252. 0051: 20 of 20 checks in the sandbox. Every administration page checked
    for accessibility and sideways scrolling at 1,440, 820 and 390 px. Production build and its boundary check pass.
  - *CI evidence:* 16 of 16 checks on both pull requests, including the full browser suites and the database tests.
  - *Staging evidence (26 December 2026, 22:24 to 22:43 UTC).* 0051 applied in one transaction with its history row, before the page; only `move_lesson` was added, and every other function,
    policy, column and lesson position was unchanged. In a rolled-back test, course staff could move a lesson; a learner, an Organization Admin who is not on the course, a Platform Admin
    and an outsider were refused, as was a module of another course. Signed in as an Organization Admin: a module and a reading lesson were added, written, saved with Ctrl+S and moved to
    another module, and the database agreed. A published course, People, Certificates, a certificate design, Learners and Organization details opened without errors at 1,440 and 390 px,
    with nothing off the side; the phone row menu stayed open. That account was still refused the AQS admin pages and another organization's pages. No email, invitation or enrollment was created.
  - *AQS admin pages on staging (26 December 2026, 22:54 to 22:57 UTC), signed in as a Platform Admin, looking only.* The overview, organizations (list, new, and one with its four tabs),
    workspace requests (new and approved), courses, video reviews (published, rejected, withdrawn), reports, support lookup and video storage opened without errors at 1,440 px; the main ones
    also at 390 px, with nothing off the side. Admins' names stay hidden from AQS there. The invite and question forms opened and were closed unsent. No request, video, organization,
    invitation or email changed. The logs show no page errors. They do show the limit on joining by email domain (20 tries an hour for each person) reached by the checker: the app tries on
    every full page load, not once per sign-in as the function's comment says. The app ignores the refusal.
  - *Not tried on staging:* sending invitations, changing roles, saving a certificate design, assigning, suspending, and deciding on a request or video. No video is waiting for review
    there, so that decision panel was seen only in its "Nothing to decide" state.
  - *Small defects found there (fixed locally on 27 December, below):* after a lesson is moved, the bar still says "Lesson saved."; a screen reader hears "1 quizzes" on the Learners page's Quiz results tab.
  - *Left on staging:* "ZZ Second module" and "ZZ Reading to move" in the draft course "ZZ Quiz form check".
  - *Way back:* the web app from `86b5493`; then `supabase/rollbacks/0051_move_lesson.rollback.sql` and its history row.
  - *Not verified:* a screen reader, a real phone, and people who did not build it. Compared with Figma by eye; there is no automatic picture comparison.
- **Learner and sign-in pages are redesigned (D49; 27 December 2026) and live on staging (PRs #203, #204; web app only), not on production.**
  Research, comparison, design and the "nothing may be lost" table: `docs/redesign/learner-and-sign-in.md`. Figma page 12, L1 to L8, M1 to M4, N1 to N6.
  - *Course details:* a view for deciding and a view for continuing at one address. *Quiz:* start, one question at a time, check your answers, result, review. *Completion:* what the
    learner can now do, the certificate and what is next. *Certificates:* shown as sheets, shared by a link that checks itself. *Sign-in, sign-up, passwords, invitations:* titles that say what
    the page does, password rules ticked while typing, the confirmation email can be sent again, and an invitation says what its role can do.
  - *Changed on purpose:* a new password is typed once instead of twice.
  - *The two small defects found on staging are fixed, with tests:* the save bar no longer says "Lesson saved." after a lesson is moved; one quiz is read as "1 quiz".
  - *No database, Edge Function or setting changes, and no new dependency.*
  - *Evidence on this computer, with simulated data:* live browser suite 790 passed, 144 skipped (picture scripts), 4 failed, 1 not run: three looked for the course picture in its old frame, corrected and passing; the fourth, which also stops the one after it, is the known Windows-only one in `live-phase-a`. Small fixes made after that run were tested with the suites they touch, not with another full run. Two tests in `live-legal` that open many pages take about 20 seconds here, their limit, and time out when the computer is busy; they pass alone. Previews 500 of 501; the last still expected the old sign-in title, corrected and passing. Unit 205, functions 252, lint and the production build with its boundary check pass. Pictures of 38 states at 1,440, 820 and 390 px, with nothing off the side; accessibility checks on the new pages at 1,440 and 390 px.
  - *Tests changed because the design changed* (dated notes beside them where the reason is not plain): quiz steps and headings, sign-in title and keyboard order, one password box, certificate page
    headings, course facts. New: `e2e-live/live-learner-redesign.spec.ts`.
  - *CI evidence:* 16 of 16 checks on both pull requests, including the test that cannot run on Windows.
  - *Staging evidence (27 December 2026, 01:57 to 01:59 UTC), looking only.* Signed out, at 1,440 and 390 px: course details, sign-in, sign-up, forgotten password, a password page without a
    link, an invitation page without a link, the certificate check (empty, a real certificate by link, an unknown ID), get started and home. All opened with no error, nothing off the side and
    no accessibility violation. The link to a real certificate checked itself. Signed in as a Platform Admin: an open course, "Expand all", an archived finished course, its completion page,
    an empty certificates page, My courses, and the result and review of an old quiz; the course and the result also at 390 px. The logs show no errors, and the numbers of enrollments,
    finished lessons, attempts, emails, invitations and accounts did not change.
  - *Staging evidence as a learner (27 December 2026, 02:19 to 02:22 UTC, Owen Ganza, one quiz attempt approved by the owner).* The course in progress opened on its "Up next" lesson. One final quiz of 16
    questions was taken through the real pages: each question moved the focus to its heading, going back kept the answers, the check page marked the one left blank, the warning led to it, and
    leaving asked first and lost nothing. One answer was wrong on purpose. The page said 94% and "You passed"; the database holds one attempt, 94, passed, and one more finished lesson. No email was
    sent. The review showed all 16 or only the wrong one. Two certificates, one certificate's page, what "Copy link" and "Copy ID" copy, and the completion page of a finished course were right. Five of
    these pages at 390 px: nothing off the side. No errors in the page or the logs.
  - *Two small things seen there (fixed below):* the header read "Quiz complete · 100%" beside a score of 94%, and the review could list a question's options in another order than the quiz did.
  - *Not tried on staging:* a failed attempt, downloading a certificate from the new pages. *Not tried, sends email or changes an account:* signing up, sending the confirmation again, saving a new password, accepting an invitation.
  - *Small defect found there (fixed below):* a course joined and finished just after midnight could read "Enrolled 3 Nov" and "Completed 2 Nov", because completion dates follow the certificate (UTC) and
    enrollment dates the viewer's own time zone.
  - *The three small defects are fixed and live on staging (27 December 2026, PRs #205 `8cc0665` and #206 `4ad9090`; web app only).* The result header says "Quiz complete" without a percentage. The review
    orders the answers with the key stored with the learner's best attempt, which their own access already lets them read: no database change. Beside a completion date, the enrollment date
    follows the certificate's calendar (UTC); before that it is the reader's own day. *Local evidence:* the four new browser tests failed before and pass now; 208 unit tests; the related live
    browser tests 434 passed, 1 failed (it cannot run on Windows) and 1 after it did not run; previews 246 passed; lint and the production build check pass. For two questions, the key stored on staging gives the order seen there.
    *CI:* 16 of 16 checks on each PR. *Staging evidence (03:18 to 03:21 UTC, Owen Ganza, looking only; build `index-B7yZ0V0k.js`):* "Quiz complete" without a percentage beside 94%, at 1440 and 390 px. The
    review of two quizzes gives the order that follows from the stored key, 16 of 16 questions each; one has two attempts and follows the better, second one. Two questions were also compared with the order noted
    while taking the quiz. Record counts unchanged; no errors in the logs. *Not seen on staging:* an enrollment date beside a completion date around midnight, because both finished courses of that account were
    assigned and show no enrollment date; a browser test covers it. *Way back:* `f7a2cdb`.
  - *Way back:* the web app from `b0cfc25`.
  - *Not verified:* a screen reader, a real phone, and people who did not build it. Compared with Figma by eye.
- **Tester tasks rehearsed on the redesigned pages (27 December 2026, staging, 03:21 to about 04:25 UTC).** By the builder, not an outside tester, so it shows that the tasks can be done, not that they are easy.
  - *Staging evidence:* all seven tasks work. ZZ Tester 10 was invited, signed up, confirmed and joined Larkfield Foods (25 seconds once the email option was chosen); started the cybersecurity
    course, finished module 1 at phone width, left and came back to lesson 4; the pages said 6 of 24, as the database does; a certificate checked as valid. As an instructor the account built a course with
    one page and a two-question quiz and proposed it (about two minutes). An Organization Admin approved it, assigned it to ZZ Test Learner for 1 January 2027 and saw "Not started". Assigning
    sent no email, and the logs show no failed requests.
  - *Found and fixed, live on staging since 28 December 2026, 21:42 UTC (PRs #207 `e451104` and #208 `6150e2a`; web app only):* "scam emails" found no course; after a dropped connection a page could stay without its styles; the invitation page
    did not say an account can be made with email (the first try signed in with the wrong Google account); the front page showed a signed-in person an example that looked like their own progress; a new learner
    was greeted "Welcome back"; the question before leaving unsaved work had no way to save; beside a quiz, answers already typed were called missing until saved; nothing led from a finished lesson to
    "Review and publish", nor from assigning to the learners' progress. A page whose code fails to load is now tried a third time after a second.
  - *Local evidence (`eb8165d`, 28 December):* live browser tests 810 passed, 1 failed (it cannot start `npx` on Windows) and 1 after it did not run, 144 skipped; previews 501 passed; 210 unit tests; lint, build and the production build check pass.
    No database changes. *CI:* 16 of 16 checks on each PR. *Staging evidence (kevin john, build `index-NIZBw_CY.js`):* "scam emails" shows two close matches, at 1280 and 390 px; the front page shows "Go to my workspace" and
    no example; "See their progress" opens the right course's learners; no failed requests in the logs. *Not seen on staging:* "Save and continue", the quiz panel and the way to "Review and publish" (that account is on
    no draft's staff), the invitation page, the greeting for a new learner, and a dropped connection. *Clean-up (owner approved):* "ZZ Tester 10: Kitchen hygiene" is archived and ZZ Tester 10 is a learner only.
    *Way back:* `4ad9090`. The cause of the dropped connections is unknown: ten downloads after 5 to 25 idle seconds all worked.
  - *Seen, left as it is:* a knowledge check is labelled "Reading"; the approval page does not name the proposer; ZZ Tester 1 and 10 have the same initials. *For the subject reader:* the
    cybersecurity course says 2 h 45 min in its first lesson and about 1 h 5 min on its page.
- **The design system leftovers are done and on staging (30 December 2026, #209 and #210).** No database, Edge Function or setting changes, and no new dependency.
  - *Text sizes and widths:* the real app's styles use only the sizes in `tokens.css` and eight screen widths. `tests/unit/design-rules.test.mjs` fails when a page brings its own.
  - *Tablets:* the facts of a table row stand beside each other instead of one line each; filters fit one line. Figma page 12 has six new 768 px screens (People, Learners, organization overview, learner home,
    course details, check your answers), beside the 820 px course workspace that was there.
  - *Automatic picture check:* `e2e-live/live-approved-pictures.spec.ts` compares 15 pages at 1440, 768 and 390 px with the pictures in `e2e-live/approved-pictures`, as the average colour of 8 px squares.
    Tried out: another way of drawing letters changes no square; a new button colour, a missing button, a title 2 px bigger or content 6 px lower is noticed on the pages where it shows. The
    pictures show the built pages with sample data. They were compared with Figma by eye, so the check guards against change; it does not compare with Figma itself. After a change that was meant:
    `APPROVE_PICTURES=1`, look at the pictures, commit them. The first CI run failed 31 of the 45: Chromium on Linux rounded the width of every letter, so lines wrapped elsewhere. The check now starts the browser with `--font-render-hinting=none` and passes on both systems at the same limit; a failure also says where on the page it differs.
  - *Click speed:* `CLICK_SPEED=1 npx playwright test -c playwright.live.config.ts live-click-speed` (17 actions, the built app, sample data, five readings each, processor slowed four times). 16 of 17 answer
    within 0.2 s. Opening "Invite people" takes about 0.29 s there and 0.07 s at normal speed; two attempts to make it faster changed nothing and were taken back.
  - *Two details from the rehearsal:* learners see "Knowledge check" instead of "Reading" (all 56 on staging have it in their title; authors still see the stored type). The approval page says
    when a course was proposed, and tells an Organization Admin by whom. AQS sees only the date, because it is not shown the names of an organization's people.
  - *Also fixed:* the notice on the platform overview touched the figures under it; "100%" broke over two lines on a tablet; the "1 course match" count was squeezed on windows about 1,024 px wide.
  - *Evidence on this computer, with simulated data:* live browser suite 854 passed, 154 skipped (picture scripts and the click measurement), 4 failed, 1 not run: one is the known Windows-only test, which also stops the one after it; three timed out during a run in which the computer went to sleep, and pass when repeated (12 of 12). The search count was fixed after that run and tested with the 48 tests it touches. Previews 504 of 504, unit 213, functions 252, lint, build and the production build check pass.
  - *Release (staging evidence):* CI passed all 16 checks on both pull requests, including the two tests that cannot run on Windows. The first run of #209 failed only in the new picture check (above). Staging serves
    `index-CS_l3QWz.js` from `332a3d3`; way back `6150e2a`; production unchanged. Seen as kevin john, without saving anything: "14 courses" on one line at 1,024 px (it was split over two); facts side by side at
    768 px on the platform overview, organizations, people and learners; "Knowledge check" on all four of a course's checks; People, platform overview and course search do not run off a 390 px screen. No failed
    request in the logs; enrollments, progress and emails unchanged.
  - *Not seen on staging:* when and by whom a course was proposed (no course is waiting for approval).
  - *Found: a due date could show as the next day.* See the next entry.
- **Due dates are one day for everyone; on staging (30 December 2026, #211 and #212).** No database, Edge Function or setting changes.
  - *Fault:* a due date was saved as 23:59 on the clock of the person who assigned the course and shown on the reader's clock. Assigned at UTC+2 for 1 January, it read "2 Jan 2027" at UTC+3. Older than #209.
  - *Now:* `dueAtEndOf` saves the last minute of the chosen day in UTC, and `formatDueDate` shows it in UTC, on the learner home, My courses, the course page and the Learners list. Certificate dates already worked that way.
    Dates saved earlier from UTC or further east read correctly without being changed.
  - *Effect on "Overdue":* it follows the end of the day in UTC, which is 01:59 the next morning in Rwanda (it was 23:59). West of UTC it can say "Overdue" on the evening of the due day itself.
  - *Evidence on this computer, with simulated data:* `e2e-live/live-due-date.spec.ts` (Nairobi, Kigali, Auckland, New York; 28 tests) and four unit tests; run on the old code, the Rwanda tests failed on the new way of saving. After the fix 286 of 286 related live browser tests pass (learner, teaching, administration, certificates, the picture check), with unit 217, lint, build and the production build check. CI passed all 16 checks on both pull requests.
  - *Staging evidence:* `index-C_wjVJqT.js` from `6886a7b`; way back `332a3d3`; production unchanged. On a computer at UTC+3 the Learners list said "2 Jan 2027" for two courses due on 1 January before the release and
    "1 Jan 2027" after it, with the saved dates untouched. No failed request; enrollments, progress and emails unchanged.
  - *Not tried on staging:* choosing a new due date (it would save an assignment), and the learner's own pages with a due date (kevin john has none).
- Found for the content decision: public alone does not let anyone start the 14 courses (`docs/content-and-names-package.md`, 5).

## 7. Complete means
All agreed work integrated; critical functions regression-tested; key journeys pass for each role; performance,
accessibility, security and responsive behaviour checked; staging evidence for every claim; defects and risks disclosed;
handover and production-readiness assessment written. Targets: main content within 2.5 s, response within 0.2 s, page
changes settled within 1 s, no known serious defects, no placeholder names, realistic durations.

## 8. Next actions
**Order changed by the owner, 29 December 2026: all manual testing moves to the end, in one round, still before go-live.** That round holds the outside testers, the owner's own try of the learner journey, a screen
reader, a real phone, and the steps not yet tried on staging. Until then phases 3 to 5 stay "built, not accepted". Automated tests and the staging check of each release go on as before.
The design system leftovers are on staging (section 6). No building work is planned until the testing round, the subject readers or the reviewer give something to act on.

**The round was opened on 30 December 2026 and has no results yet.** Everything it covers is on one page, `docs/final-test-round.md`: outside testers, the owner's own try, a real phone, a screen reader and the remaining course and admin steps.
Checked on staging that day as kevin john, on the redesigned People page: ZZ Tester 1 was suspended (left the active list; status "suspended" in the database) and reinstated through "Lift suspension" (active, Learner as before).
No email, no failed request. What the member themself sees while suspended was not looked at. A new due date could not be tried with that account, because Larkfield Foods has no published course; task 7 of the tester guide covers it.
No outside person has tested yet, so phases 3 to 6 stay open.

**First finding of the round (owner's own try, 30 December 2026):** a password link was asked for in one browser and opened in another, so it was refused, and the refused click used it up. The staging logs show both browsers, 25 seconds apart.
The warning to use the same browser was only in the side panel, which narrow windows and phones don't show. "Check your email" now says it in the text itself, and the refusal page says to ask for a new link there and open it in the same browser
(branch `fix/reset-link-same-browser`, on this computer only, not released; four tests failed before and pass now). *Still a limit:* asking on a computer and opening the email on a phone cannot work with these links. Links that work anywhere need a changed
email template in Supabase's settings, which needs the owner's approval.

**Second finding (same try, 30 December 2026):** the owner likes the design, except where the lesson's buttons stood: "Mark as done" under the course list and the other two at the far edge of the screen. They now stand in the lesson's own column:
"Previous lesson" on the left, "Mark as done" beside "Next lesson" on the right, as the quiz page already did. The bar stays visible at the bottom; phones keep "Mark as done" on its own row. The instructor's preview follows.
Figma page 12: "G · Lesson — Reading, actions in line with the text", "Reading, done" and "Reading (390)". Way of working and rules are unchanged. Branch `fix/lesson-actions` (on top of the reset fix), on this computer only, not released.
Nine new browser tests, eight of which failed before; two stored lesson pictures replaced on purpose, the other 43 match. The approved knowledge check screen shows one button, "Mark as done and continue"; the built page has two. That is still open, for the owner to choose.
Checked in the records: ZZ Tester 10 set a new password through the reset link and signed in (06:05 to 06:06 UTC), and has 7 of 24 lessons done.

**Third finding (same try):** a certificate being prepared gave no idea how long it takes. The completion page and both certificate pages now say "It's usually ready within 15 minutes.", and after 30 minutes "It's taking longer than usual."
Basis: the job runs every 15 minutes on staging and in production, and the six certificates made on staging took 0.2 to 11 minutes. On this computer only, not released; two browser tests failed before and pass now, one unit test is new.
The page does not refresh itself, so someone waiting on it must reload to see the finished certificate.

**The owner's try, checked in the records (30 December 2026, ZZ Tester 10):** password reset, 24 of 24 lessons, final assessment failed on purpose (25%), then passed (100%) at 06:57 UTC, course completed at the same moment, certificate file made at 07:00 UTC. The email was accepted for sending at 07:05 UTC. Signed out, the public check says "This certificate is valid" with the right name, course, organization and day; the first answer took more than five seconds.
The owner says they like the design now and that every step worked. The logs show no download of the finished certificate file yet, so opening that file is still to be done.

**Phase 3, learner journey: accepted by the owner on 30 December 2026**, after that try, together with the release of its three fixes to staging. Phases 4 and 5 stay "built, not accepted" until the outside testers' round.

**Released to staging (30 December 2026):** #213 into `integration` (`4e38da6`) and #214 into `feature/first-release` (`3a416e1`), each after 16 of 16 checks passed, review bypass used on those two only. Build `index-GS-KkbF2.js`, live by 07:35 UTC; no database, function or configuration change.
- Seen on staging, signed out, at 722 px: the page for a password link that no longer works gives the same-browser advice in its main text.
- Found in the files staging serves, not seen on a page: the "Check your email" wording, the lesson buttons' new layout, the certificate waiting time.
- No failed request in the API logs from 07:06 UTC to the check. Production unchanged (`index-CRobJaQz.js`). Way back: revert #214 (previous staging merge `6886a7b`).

**Part 5, course and admin steps (staging, 30 December 2026, 07:40 to 07:43 UTC, as Owen Ganza in Tembera Ridge Logistics):** all three steps work.
- "Save and continue": text added to "ZZ Reading to move" in the draft "ZZ Quiz form check", left through the question; the new text was there after a full reload and in the database.
- File: `zz-test-file.txt` (73 bytes) uploaded, then "Download": access checked, link signed, file served (200). The browser pane does not show where it saves, so the saved copy was not seen.
- Certificate design: on "ZZ TEST TEMPLATE" (not in use) the organization line dragged from 63% to 68.8% down and saved; it stayed after a reload. Its other lines and the design in use are unchanged.
- No email sent (21 before and after), six certificates before and after, no failed request in 146. Left on staging: the longer test text, the test file and the moved line.
- The lesson buttons' new layout was seen on staging in the learner preview, at 1280 px. The owner's certificate file (ZZ Tester 10) is complete, nothing cut off.
- Found on the way: the instructor's "Preview as learner" left out the lesson count under each module's name, so the names looked cut off. Fixed on this computer with a test that failed before, not released.

**Part 3, a real phone (staging, 30 December 2026, iPhone with Safari, ZZ Tester 10):** the owner reports that all five steps went well.
- In the logs: signed in 07:56 UTC, then courses, lessons and certificates opened until 08:03 with no failed request; nothing saved (24 lessons, one enrollment, 21 emails, as before).
- Four sign-ins were refused first (07:48 to 07:50): the hyphen in `aqs-tester10` had been left out. The page's message was right.
- The keyboard, turning the phone and flight mode leave no trace in the logs, so those rest on the owner's report. Android has not been tried.

In that round, five to eight people who did not build AQS follow the tester guide on staging. **Nobody has done this yet (27 December 2026).** The guide was checked against the redesigned pages, on staging and in the code, and corrected: testers start at number 2, because ZZ Tester 1 already joined Larkfield Foods; task 6 ends at "Awaiting approval"; one Save bar replaces the buttons per question. The owner brings the people and runs the sessions. Also on staging: a sign-up with the confirmation email sent again.
No page in `docs/redesign/pages.md` is left to redesign.

The handover and production-readiness assessment is `docs/final-handover.md`. The programme is not complete until these are done:
1. Owner: protect the `production` branch, two tutorial videos, a support address, the three backup schemas on staging.
2. Owner: testing by people who did not build it (`docs/tester-guide.md`); then fix what they find.
3. Owner decisions: the known defects and the production blockers in the handover, sections 5 and 7.
