# Redesign Phase 3: staging deployment and verification report

Date: 14 December 2026. Evidence labels:

- **staging**: the real site and database;
- **mocked**: Playwright with a mocked API;
- **sandbox**: local checks.

## 0. Final state (closure, 14 December 2026)

The four staging fixes are now live too:

- The owner merged PR #88 into `integration` (`2e03286`), then PR #89 into `feature/first-release` (merge `4b2d275582ef5033c7313f1c0d3cfb997b69bbe2`).
- Render deployed it automatically: deploy `dep-dcg5h1vf3r2c73fs6e50`, started 20:58:47 UTC, live at 20:59:33 UTC. The new page bundle is `index-KY1NDpoj.js`.
- Rollback target if needed: deploy `dep-dcg3m1favr4c73c4oii0` (commit `34da082`).
- Staging evidence, read from the files the live site serves:

| Fix | Found in the served file |
|---|---|
| 1 Quiz score style (serif, 56 px) | `LiveQuizPage-DHoVb0YL.css` |
| 2 Certificate ruler (142 x 14 px, whole-pixel ticks) | `LiveMyCertificates-CbpEMLuU.css` |
| 3 Card padding on phones (20 px / 16 px under 768 px) | `ui-doeovGxy.css` |
| 4 Phone top bar shows the page title | `navigation-CYsUeyRO.js` |

  The fixes were not viewed on signed-in pages after this deploy, because no test account was signed in.
  The mocked tests check how they look (section 5).
- CI was green on PR #88, on `integration` `2e03286` and on PR #89.
- No Render setting, environment variable, database object, Auth setting or production system was changed.

The rest of this report describes the checks made on the first redesign deploy.

## 1. What is on staging

| Item | Value |
|---|---|
| Deployed commit | `34da0822d52775bb8011bfadb61c01131d1152c5` (merge of PR #86); same files as `69a2e4f` (PR #87) |
| Render service | `aqs-learning-staging` (`srv-dbjoage7bikc73838tpg`), https://aqs-learning-staging.onrender.com |
| Render deploy | `dep-dcg3m1favr4c73c4oii0`, started by the new commit at 18:52:53 UTC, live at 18:54:11 UTC |
| Previous deploy (rollback target) | `dep-dccbftek1f9s73a7h1dg`, commit `3c51ead` |
| Page bundle | `index-DQcz96gW.js` (was `index-Aq2MEZ_Q.js`) |
| Render settings, environment variables | unchanged (same branch, build, plan; same three variable names) |
| Database | unchanged (migrations 0001–0031, 0033) |
| Production | none exists for AQS; nothing else in the Render workspace was touched |

The deployment was started by the owner's merge of PR #86. Claude did not trigger, retry or roll back anything.

## 2. Accounts and roles used

| Session | Verified roles | How it was verified |
|---|---|---|
| Existing browser session (Org B test account) | Organization Admin and Learner of ZZ Test Org B; can open Org B's Teaching Studio; not a Platform Admin | Profile page and workspace switcher on staging; `/admin` answers "You don't have access" |
| Signed out | none | The session was set aside in the same browser storage, then restored unchanged (no server sign-out) |
| Platform Admin (owner's account, signed in by the owner) | Platform Admin | Workspace block "AQS Platform Control Center, PLATFORM-WIDE"; account menu says Platform Admin. Signed out through the app menu when finished |
| Instructor only | not tested | No Instructor-only account was signed in. The Teaching Studio was checked with Org Admin rights; Instructor-only rules are covered by the database and mocked tests |

After the Platform Admin sign-out, the set-aside Org B session was put back, but the app refused it and
cleared it (the stored session had expired). The Org B account must sign in again in the browser pane
if more checks are wanted. Nothing on the server changed.

No new users, no emails sent, no data changed. One public certificate check was made with a synthetic
certificate ID (a read).

## 3. Verified on staging

### 3.1 Organization workspace (Org Admin, ZZ Test Org B)

| Route | 1440 | 768 | 390 | Result |
|---|---|---|---|---|
| `/o/zz-test-org-b/manage` | pass | pass | pass | Workspace block, breadcrumb "ZZ Test Org B / Dashboard"; status strip; two bar charts; invitations donut |
| `members` | pass | pass | — | Tabs and counts (All 2, Learners 1, Instructors 1, Admins 1); cards on tablet |
| `invitations` | pass | — | pass | Invite form (not submitted); 6 invitation rows; domains card |
| `certificates` | pass | — | — | Upload form (not used); templates; issued |
| `settings` | pass | — | — | Read-only details |

Data check (read-only SQL on staging, counts only):

- **Invitations donut:** shows 3 accepted and 2 revoked, total 5. The database has accepted 3 and revoked 2. **Match.**
- **Course counts:** the Studio and the course list show 9 courses (5 draft, 2 published, 2 archived). The database has the same. **Match.**
- **Landing page:** shows "No courses yet". The database has 0 public published courses. **Match.**

### 3.2 Teaching Studio (opened by the Org Admin)

| Route | 1440 | 768 | 390 | Result |
|---|---|---|---|---|
| `/o/zz-test-org-b/teach` | pass | — | pass | Status strip (9 / 2 / 3), completion and quiz charts |
| `courses` | pass | pass | — | 9 courses with statuses |
| `learners` | pass | — | — | 1 learner, progress, status |
| `courses/:courseId` (course builder) | pass | — | pass | Tabs, outline, lesson editor (no edit made); in-page breadcrumb (D-2) |
| `courses/:courseId/quizzes/:quizId` (quiz builder) | pass | — | — | Opens read-only ("waiting for approval, or you are not its course staff"); 1 question |
| `courses/:courseId/preview` | pass | — | — | "Nothing is recorded" banner, outline, lesson |

### 3.3 Learner (Org B)

| Route | 1440 | 768 | 390 | Result |
|---|---|---|---|---|
| `/learn` | pass | pass | pass | Serif greeting, continue-learning card with cover, status strip, My courses |
| `/my-courses` | pass | — | — | Sort, tabs with counts, progress |
| `/catalog` (signed in) | pass | — | pass | Workspace title style; 2 courses |
| `/certificates` | pass | — | — | 1 issued certificate |
| `/certificates/:id` | pass | — | pass | Summary, how to check it, Download button present (not clicked) |
| lesson page | pass | pass | — | Light outline, progress arc 33%, archived-course banner, attachment |
| quiz page (result) | pass | — | pass | 100% Passed, progress ring complete (green) |
| completion page | pass | — | — | "Congratulations!", Download certificate |
| `/courses/:id` (course page) | pass | — | — | Ink hero, serif title |
| `/profile` | pass | — | pass | Name, organisations and roles |
| Drawer (390) | pass | | | Workspace block, switcher, menu |
| Workspace switching | pass | | | Learner → Organization workspace: shell colour and names change |

### 3.4 Isolation (Org B account)

| Attempt | Result |
|---|---|
| `/admin` | "You don't have access to this page" |
| Org A manage, Org A Teaching Studio, Org A course builder | "You don't have access to this page"; no Org A name shown |
| Org A private course page `/courses/<id>` | "We couldn't find that page" |
| Org A course lesson URL | "We couldn't find that page" |

### 3.5 Public and sign-in pages (signed out)

| Route | 1440 | 390 | Result |
|---|---|---|---|
| `/` | pass | pass | Paper hero, serif heading, photo, network, "No courses yet" (no public course on staging) |
| `/get-started`, `/request-workspace` | pass | pass | Three cards; seven sections (not submitted) |
| `/sign-in`, `/sign-up`, `/forgot-password` | pass | pass | Ink panel, serif headline, photo; Google and email/password |
| `/sign-in?error=cancelled` | pass | | Explains the cancellation |
| `/reset-password` (signed in) | pass | | Form shown, not submitted |
| `/invite` (no token) | pass | | "We can't find this invitation" |
| `/catalog` (signed out) | | pass | Serif title, empty state |
| `/verify-certificate` | pass | | A real synthetic ID returns "This certificate is valid" with the minimal fields |
| `/about`, `/help`, `/terms`, not-found page | pass | pass | |
| Security headers | pass | | All six present |

No page scrolled sideways at any width tested; no console errors on the pages read.

## 4. Defects

### Found on staging and fixed (PR #88; live since deploy `dep-dcg5h1vf3r2c73fs6e50`)

| # | Defect | Fix | Retest |
|---|---|---|---|
| 1 | Quiz result score in Inter Bold navy; Figma uses Source Serif 4 SemiBold 56, ink | Quiz score style | New preview test; quiz specs pass |
| 2 | Certificate summary ruler ticks looked uneven (1.5 px lines) | Whole-pixel ticks | New live assertion; certificate specs pass |
| 3 | Cards on phones kept 32 px inner space; card content narrower than the page (Figma ~16 px) | 20 px large, 16 px medium on phones | New preview test at 1440 and 390 |
| 4 | Phone top bar on Profile showed "AQS E-Learning / Learner" instead of the page | Page title with the workspace under it | New live test |

These fixes are on branch `fe/phase-3-staging-fixes` (commit `61f7a79`), PR #88 into `integration`.
They reached staging through PR #89 (see section 0).

### Found and not fixed (not caused by the redesign)

| # | Finding | Why not fixed here |
|---|---|---|
| 5 | Copy: "1 learners", "1 lessons", "attempt(s)" in a few places | Wording from before the redesign; a separate copy fix |
| 6 | LinkedIn sign-in not shown on staging | `VITE_AUTH_PROVIDERS` is not set on Render, so the app's default (Google, email) applies. Turning LinkedIn on needs a Render variable and the LinkedIn provider in Supabase Auth: configuration the owner must approve |
| 7 | Offline and error banners were not triggered on staging | The pane cannot cut its network; the mocked tests cover these states |

## 5. Automated checks

| Check | On `69a2e4f` (deployed files) | On `61f7a79` (fixes) |
|---|---|---|
| Lint, type check, build, production-build check | pass | pass |
| Unit tests | 118 passed | 118 passed |
| Function tests | 143 passed | 143 passed |
| Preview tests | 496 passed | 498 passed (2 new) |
| Live-mode tests | 498 passed | 499 passed (1 new; 126 skipped = the opt-in screenshot set, same as before) |
| GitHub CI | all jobs green (push and PR #86) | all jobs green on `61f7a79` (push and PR #88 runs) |

All of these are mocked or sandbox evidence, not staging.

## 6. Platform Admin

Checked on staging with the owner's Platform Admin account. Nothing was submitted or changed.

| Route | 1440 | 768 | 390 | Result |
|---|---|---|---|---|
| `/admin` | pass | pass | pass | Breadcrumb "Control Center / Overview"; stats Organizations 3 (3 active, 0 draft, 0 suspended), Learners 2, Platform Admins 2; organizations donut Active 3 (100%); courses donut Published 2, Draft 8, Archived 2 (total 12); phone top bar shows "Overview, PLATFORM-WIDE" |
| `/admin/organizations` | pass | — | pass | 3 organizations; cards on phones |
| `/admin/organizations/:id` | pass | — | — | ZZ Test Kestrel Training Ltd, Active; breadcrumb; four stat cards |
| `/admin/organizations/:id/review` | pass | — | — | Opens, no alerts |
| `/admin/organizations/new` | — | — | — | Not opened (creating an organization is a data change) |
| `/admin/requests` | pass | — | — | Status tabs; 1 request |
| `/admin/requests/:id` | pass | pass | — | Approved request: Organisation, Contact, Training, Documents, History, Review sections |
| `/admin/users` | pass | — | — | Support lookup (no search made) |
| `/admin/courses` | pass | — | — | 1 platform course, Draft |
| `/admin/video-reviews` | pass | — | — | Tabs; empty (no submissions on staging) |
| `/admin/video-reviews/<unknown id>` | pass | — | — | Refused safely: "You do not have permission to do that." |
| `/admin/reports` | pass | — | — | Opens, no alerts |

Data check (read-only SQL, counts only): 3 active organizations; 12 courses in total (Org B 9, Org A 2
drafts, 1 platform draft): 2 published, 8 draft, 2 archived. **Match** with both donuts.

Isolation for the Platform Admin: `/o/zz-test-org-b/manage` and `/o/zz-test-org-b/teach` answer
"You don't have access to this page". A Platform Admin is not an organization member, so this is the
expected rule (D21, D27): platform staff use the Control Center, not a client workspace.

No horizontal scroll on any page above, at any width tested.

## 7. Stability and production

- Staging is stable and the redesign is still live: at the end of testing Render still lists `dep-dcg3m1favr4c73c4oii0` (commit `34da082`) as live, and the site serves `index-DQcz96gW.js`. No new deploy was started.
- No production change: AQS has no production service; the only Render service touched is staging,
  and only by the owner's merge.
- No Render setting, environment variable, Auth setting or database object was changed.
