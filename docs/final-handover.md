# AQS Learning Platform: final handover and production readiness

26 December 2026. Prepared by Claude, who also built most of this work, so read it as evidence to test, not as an independent sign-off.
Details and earlier evidence: `docs/implementation-record.md`. Owner decisions: `docs/decisions.md` (D46 to D48 for this work).

## 1. Where things stand

| Question | Answer |
|---|---|
| Is the agreed engineering work done? | Yes, on staging. Everything planned is built, merged and checked there, with the limits in section 5 |
| Is the programme complete by its own definition? | **No.** It still needs the owner's items in section 6, and people who did not build it to test it |
| Is it ready for production? | **No.** Section 7 lists what blocks it. None of the known blockers is an unfinished feature |
| Was production changed by this work? | No. It still serves the version of 22 December |

**Labels.** *CI*: GitHub's automated run, with simulated data in the browser tests. *Staging*: seen on the live staging site or read from its
database. *Record*: written in an earlier project document and not checked again here.

| Baseline | Value |
|---|---|
| `integration` | `372994b`, pull request #189 |
| `feature/first-release` (deploys staging) | `f8c0d0a`, pull request #190, build `index-wYPPy3l3.js` |
| Staging database | migrations to 0049 |
| `production` | `d70ccff`, 22 December; site file dated 22 December 10:19 UTC (checked 26 December) |

## 2. What was asked for, and what exists now

| Concern | Now | Evidence |
|---|---|---|
| Too complicated to move around | One menu for each organization, with teaching inside it; one course list pattern; course cards show the same facts | CI, staging |
| Dated, crowded design | New home page, dashboards, lists and lesson page, built from Figma page 12; shared type sizes and spacing | CI, staging |
| Slow and unstable | Fewer database trips on seven pages; no movement while loading; sign-out no longer lands on the wrong page | CI, timed on staging (section 4) |
| Courses hard to create | A checklist says what is missing and links to it; typed text and chosen files are protected; a decline reason is shown | CI, staging |
| Placeholder organization names | Tembera Ridge Logistics, Larkfield Foods, Marlow Bridge Training | Staging |
| Courses visible to one account only | All 14 corporate courses are public and open; every account can see and start them | Staging |
| Course times far too long | 60 to 75 minutes instead of 2 h 45 min to 4 h 45 min. **Estimates**, not measured with learners | Staging |
| Old demo courses in the lists | Nine drafts archived; two belong to the second developer and were left | Staging |
| Knowledge checks showed their answers | One question at a time, answer hidden until asked for | CI, staging |

Added in the database: course subject, level, time and outcomes, and archiving a draft (0046); decline reason (0047); correcting an
organization's name (0048); opening a published course to everyone (0049). Each has a tested rollback. No new package, service or cost.

Staging's four scheduled jobs (email, certificates, video upload, retention) ran without a failure in the 24 hours before this report.

## 3. Tests

| Suite (CI run 51890119662, pull request #186; #189 passed the same 16 checks with new search tests) | Result |
|---|---|
| Database rules | 2,413 passed, 51 files |
| Migration rollbacks | 31 passed |
| Live app in the browser | 673 passed; 126 optional screenshot tests skipped |
| Design previews in the browser | 501 passed |
| Unit, server-function and guard tests | 185, 244 and 11 passed |
| Known package vulnerabilities (`npm audit`) | 0 |

**Real accounts on staging, 24 to 26 December**

| Person | Checked |
|---|---|
| Visitor | Public pages at desktop, tablet and phone widths: no errors, sideways scrolling or automated accessibility findings. Home and course list repeated on the final build |
| Learner only | 11 pages; a whole course to a certificate and its email; password reset; accepting an invitation by email and password |
| Instructor only | 20 pages; building and proposing a course; the learner list; refusals everywhere they should be |
| Organization Admin | Members, roles, invitations, suspend and lift, assign, archive, open a course, building a course by keyboard only |
| Platform Admin | Organizations, approvals and declines, requests, support lookup |

**Access.** For the 8 accounts, access was compared before and after migrations 0040 to 0042 and 0046 to 0048, with no unintended change. For
0049, only the owning organization's admins can use it. All 25 public tables have row rules on.

**Database security notices (Supabase advisor, 26 December).** One error, on the view that shows instructor names to visitors; 139 functions
that signed-in people may call; 7 tables closed to direct access; and the leaked-password check, which needs a paid plan. All four kinds are
documented as deliberate in `docs/security/advisor-exceptions.md`, but that list was last reviewed on 7 December, with 123 functions and
4 tables. A database test in CI holds the approved list of functions. The exceptions document should be brought up to date.

## 4. Speed on staging

First visit to a page, middle of three loads, one computer and connection:

| Page | Seconds |
|---|---|
| Organization overview, organization courses, platform courses | 0.7 |
| Learners, learner home | 0.9 |
| Platform overview | 0.5 |

- The target for page changes (1 second) is met by the middle values, **not by every load**: single loads took up to 1.9 seconds.
- Main content on public pages: 0.7 to 1.7 seconds. **Sign-in sometimes misses the 2.5-second target**: 6 of 17 loads took 2.5 to 5.5 seconds
  because several files arrived late together. The cause, this connection or the host, is not known.
- The target for clicks (0.2 seconds) has not been measured with real users.
- The table was timed on 26 December after pull request #179. Later releases changed wording and one setting; it was not timed again.

## 5. Known defects and limits

**Defects**
1. The database lets an Organization Admin make a removed member active again with the old roles. No page offers it. Needs a decision.
2. The contents of course files are checked in the browser only, so a signed-in author who avoids the page could store a mislabelled file. Workspace-request
   documents and certificate templates are also checked on the server. Needs a decision on a server check for course files.
3. 105 of 276 knowledge-check questions are unfinished sentences, such as "Scope includes:". Rewriting them changes approved course text and
   needs a subject reader.
4. Course text uses British spelling and the interface American.
5. The stored summary of all 14 courses still starts with the old time. The course pages, cards and home page no longer show it.
6. Some test names remain on staging: web addresses start with "zz-test-", one test workspace request and two draft courses of the second
   developer are still named "ZZ". Visitors do not see them.
7. Course search looks in titles, descriptions and lesson titles (since #189). "scam" finds nothing because no course uses the word. **On
  staging** the words must still stand side by side as typed ("cyber awareness" finds nothing), and on a phone a visitor's results start behind
  the on-screen keyboard. Both are fixed on `fix/search-refinements` (repository evidence only, not released).
8. **On staging,** a signed-in person who opens the course list or a course page directly can see the visitors' version for a moment while
  their sign-in is renewed. Fixed on the same branch, not released.

**Limits of the evidence**
- No person outside the project has tested it. The target of 8 in 10 testers finishing each main task unaided is **unmeasured**.
- No full screen-reader pass. Automated checks and one keyboard-only course build are not a substitute.
- Joining an open course was checked in the database for all accounts, not by pressing Enroll with a real account since the redesign.
- As an instructor only: uploading files and video, withdrawing a proposal, sending a correction and cloning were not repeated.
- Certificates were issued and downloaded; nobody opened the latest PDF to look at it in this check.
- One admin alone can open a published course to the public (D48), although publishing needs two people.
- The YouTube connection still reported "connected" after more than seven days (24 December), but no upload has used it since.
- No pull request of this programme has an approving review on GitHub; the owner approved each bypass by name.

## 6. What only the owner can do

1. **Protect `production`.** Today every push to it goes live at once, unchecked. GitHub, Settings > Rules > Rulesets > Release branches: add
   `production` to the target branches, turn on "Require status checks to pass" and add `Lint, build and unit tests`,
   `Database tests (simulated PostgreSQL, not Supabase)` and `Browser tests (design previews and live mode with a mocked API)`.
2. **Two tutorial videos.** The clips in use were accepted as temporary on 21 December; neither shows AQS. One is needed for learners and one for
   Organization Admins.
3. **Testers.** Five to eight people who did not build it. The tasks, preparation and pass mark are in `docs/tester-guide.md`.
4. **Support address.** The Help page shows a personal Gmail address, and email is sent from one.
5. **Staging backups.** Three old backup copies remain; one holds personal data. The app cannot reach them. Say when to delete them.
6. **The second developer's open pull requests.** #174 has no content to merge. #175 records the password rule but uses the number D46, which
   is taken; it needs a new number, such as D49.

## 7. Production readiness: not ready

Production exists since 22 December, on free plans. According to the record of that day it is empty: no courses and no organizations.
Its database and settings were not inspected for this report.

| # | Blocker | Who |
|---|---|---|
| 1 | Section 6, items 1 to 4 | Owner |
| 2 | Legal and privacy approval before any real personal data | Owner and legal adviser |
| 3 | Email and sign-in set-up listed as unfinished on 22 December (`docs/production-results-2026-12-22.md`): confirm each step | Owner |
| 4 | Backups: the free plan has no automatic daily backups and pauses after about a week without use. No restore has been rehearsed | Owner decides the plan; it costs money |
| 5 | Independent security review by a person outside the project (Q-7) | Owner |
| 6 | Database 10 migrations behind (0040 to 0049), web app of 22 December, two server functions changed since (`organisation-request`, `email-send`) | Claude, with approval |
| 7 | The 14 courses, their times and who may see them in production | Owner decides; then Claude |

**Release order, once approved:** back up; apply 0040 to 0049 in order, checking each; deploy the two functions; merge to `production`; check
as a visitor, a learner, an instructor and both kinds of admin. Rollbacks exist for each of the ten migrations. The first step back for
the web app is to redeploy the previous build. Procedure: `docs/runbooks/production-migrations.md`.

## 8. Picking the work up

Read `CLAUDE.md`, `docs/agent-handoff.md`, then `docs/implementation-record.md`. Work goes to `integration` by pull request; promoting it to
`feature/first-release` deploys staging. The Figma direction is page 12 of the design file.
