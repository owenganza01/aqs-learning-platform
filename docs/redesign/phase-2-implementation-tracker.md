# Redesign Phase 2: frontend implementation tracker

Branch: `fe/redesign-phase-2` (from `integration` 28973a8). Not merged, not deployed. No backend,
schema, migration, Edge Function or infrastructure change. None of the R2 branch's files
(`be/0032-r2-youtube`, open as draft PR #66) were edited.

Design source: Figma file `u78ANLKeZMv0FNLXOIcqqN` ("AQS — Complete Platform Redesign").

Evidence labels: **repository** (code in this branch), **sandbox** (local lint, type check, build,
unit tests), **mocked** (Playwright against the mocked Supabase API, synthetic "ZZ" data). Nothing
here is staging or production evidence.

## 1. Test results

Final run on commit `ea4ce58` (all suites, one after the other, on the same snapshot). The only later
commit changes this document and nothing else.

| Check | Before the redesign (28973a8) | Final | Evidence |
|---|---|---|---|
| `npm run lint` | clean | clean (0 problems) | sandbox |
| `tsc -b` | clean | clean | sandbox |
| `npm run build` | passes | passes | sandbox |
| `npm run test:unit` | 105 passed | 118 passed, 0 failed | sandbox |
| `npm run test:e2e` (preview pages) | 492 passed | 496 passed, 0 failed | mocked |
| `npm run test:e2e:live` (live mode) | 497 passed | 498 passed, 0 failed | mocked |

No test was deleted, skipped or loosened. Where the approved design changed what a test measured,
the test now checks the new design just as exactly:

- Colour assertions use the new token values (exact RGB).
- The course-picture test (8-2) checks the approved cover: theme, colours, 21 ruler ticks, clay dot, size.
- The organisation-detail statistics test checks the status strip: one layer, no outer card, a rule
  between figures.

Tests added: donut share rounding and slice accuracy (unit), the donut in every state and at three
widths (preview), the cover theme choice (unit), the certificate detail page with axe (live).

Known flaky test: `live-archive.spec.ts:83` timed out once with three workers on two CPU cores. It
passes alone (5 of 5) and in every two-worker run since.

## 2. Visual verification

Screenshots were captured at 1440, 768 and 390 px with synthetic data and read one by one, not
just counted:

- 159 screenshots of the routes in the screenshot harness (public, learner, Studio, organisation,
  platform), retaken after the shell changes.
- 39 screenshots of the eight routes that were not verified before, plus the quiz builder
  (13 states × 3 widths). Each comes with checks that the real content rendered and that nothing
  scrolls sideways.
- Donut states at three widths; the mobile drawer at 768 and 390; the R2 storage page in a trial merge.

Pages that show "Something went wrong" in the harness do so because the harness does not mock every
call (certificate templates, the quiz builder's answer keys, workspace-request lists). The live specs
cover those pages with full mocks and pass.

## 3. Status by route

Categories: Complete · Partially implemented · Not implemented · Blocked · Requires manual
intervention · Other outstanding work.

"Complete": built to the approved Figma frame with the shared system, screenshotted at the widths
listed, and the suites that cover it pass. Deviations D-1 and D-2 below apply where noted.

### Public and authentication

| Route | Status | Verified at | Notes |
|---|---|---|---|
| `/` | Complete | 1440 · 768 · 390 | Paper hero and closing band, serif display, photo and network animation kept, approved course covers, paper footer. |
| `/get-started` | Complete | 1440 · 768 · 390 | Improved usage-selection page. |
| `/request-workspace` | Complete | 1440 · 768 · 390 | Section-based form (01–07). |
| `/catalog` (signed out) | Complete | 1440 · 768 · 390 | Serif title 48/40/32. |
| `/courses/:courseId` | Complete | 1440 · 768 · 390 | Ink hero, serif title, cover. |
| `/sign-in`, `/sign-up`, `/forgot-password` | Complete | 1440 · 768 · 390 | Ink panel, serif headline, photo. |
| `/reset-password` | Complete | 1440 · 768 · 390 | Form and "This link no longer works". |
| `/auth/callback` | Complete | 1440 · 768 · 390 | "Signing you in" now in the auth layout (Figma frame); errors hand back to sign-in with the reason (verified). |
| `/invite`, `/invite/:token` | Complete | 1440 · 768 · 390 | Signed out and signed in; the token leaves the address bar (verified). |
| `/verify-certificate` | Complete | 1440 · 768 · 390 | |
| `/about`, `/contact`, `/help` | Complete | 1440 · 768 · 390 | |
| `/terms`, `/privacy`, `/cookies` | Complete | 1440 · 768 · 390 | |
| `/access-denied`, `/session-expired`, `*` | Complete | 1440 · 768 · 390 | |

### Learner workspace

| Route | Status | Verified at | Notes |
|---|---|---|---|
| `/learn` | Complete | 1440 · 768 · 390 | |
| `/my-courses`, `/catalog` (signed in), `/profile`, `/certificates` | Complete | 1440 · 768 · 390 | |
| `/certificates/:certificateId` | Complete | 1440 · 768 · 390 | Rebuilt to the Figma "Certificate detail" frame (summary, how others check it, Download). Not-found state verified. |
| `/learn/courses/:courseId/lessons/:lessonId` | Complete | 1440 · 768 · 390 | Light outline, progress arc. |
| `/learn/courses/:courseId/quizzes/:quizId` | Complete | 1440 · 768 · 390 | |
| `/learn/courses/:courseId/complete` | Complete | 1440 · 768 · 390 | |
| `/home` | Complete | n/a | Redirect only. |

### Teaching Studio

| Route | Status | Verified at | Notes |
|---|---|---|---|
| `/o/:orgSlug/teach`, `courses`, `learners` | Complete | 1440 · 768 · 390 | |
| `courses/:courseId` | Complete (D-2) | 1440 · 768 · 390 | Keeps its in-page breadcrumb. Video section is an R2-branch file: shared styles only. |
| `courses/:courseId/preview`, `preview/:lessonId` | Complete | 1440 · 768 · 390 | |
| `courses/:courseId/quizzes/:quizId` | Complete (D-2) | 1440 · 768 · 390 | Keeps its in-page breadcrumb. |

### Organization workspace

| Route | Status | Verified at | Notes |
|---|---|---|---|
| `/o/:orgSlug/manage` | Complete | 1440 · 768 · 390 | |
| `members`, `invitations`, `certificates`, `settings` | Complete | 1440 · 768 · 390 | |

### Platform admin

| Route | Status | Verified at | Notes |
|---|---|---|---|
| `/admin`, `organizations`, `organizations/new`, `reports`, `users`, `courses`, `requests`, `video-reviews` | Complete | 1440 · 768 · 390 | |
| `organizations/:orgId` and `organizations/:orgId/review` | Complete (D-2) | 1440 · 768 · 390 | Same page; in-page breadcrumb kept. |
| `requests/:requestId` | Complete (D-2) | 1440 · 768 · 390 | In-page breadcrumb kept. |
| `video-reviews/:submissionId` | Partially implemented | 1440 · 768 · 390 | Renders in the new shell and verified; its own content (an R2-branch file) is not restyled, on purpose. |
| `/admin/youtube` (video storage) | Not implemented (not in the live app) | trial merge only | Exists only on the R2 branch. In a trial merge it renders correctly in the new shell. |

## 4. Shared components

| Component | Status |
|---|---|
| Tokens, fonts (Source Serif 4, IBM Plex Mono, self-hosted, OFL) | Complete |
| Logo mark, wordmark, favicon | Complete |
| App shell: Figma workspace block at the top of the sidebar, nav icons, Figma section labels, breadcrumb header, Switch workspace with the account, mobile top bar, drawer | Complete (D-1, D-2) |
| Buttons, form fields, badges, banners, tabs, tables, status strip, empty state | Complete |
| Donut chart (with table alternative) and bar chart | Complete |
| Course cover (four themes), certificate summary, progress arc | Complete |
| Dialog, toast, skeleton | Complete (token colours) |
| Animations (landing network, state entrances; reduced motion respected) | Complete (kept) |

## 5. Charts

The donuts show counts that add up to a whole (invitations, organisations and courses by status).
Checked:

- Accuracy: slices follow the counts; a non-zero slice is drawn at least about 5° so it stays
  visible, and a unit test bounds how far any slice may differ from its share. The legend and the
  table print the exact counts.
- Shares are rounded by the largest-remainder method so they add up to 100%; a small share prints
  "<1%" (never 0%), and a share that is not the whole prints ">99%" (never 100%).
- Information kept: the organisation dashboard shows the same invitation counts as before; the
  platform overview's "Learners and courses" bar became "Courses by status" (draft, published,
  archived), and the learner total stays in the status strip above it.
- States: all zero (empty message, no ring, no table toggle), one status (full ring), loading
  (skeleton with a status for screen readers), page-level error (the page's own error banner).
- Responsive: the ring keeps its 136 px size and the legend is never cut off at 1440, 768 and 390 (tested).

## 6. R2 branch compatibility

- The R2 branch is unchanged since 13 December (c25896d, the same commit as draft PR #66).
- A trial merge of the R2 branch into this branch had no conflicts.
- In the trial merge, everything passed: type check, lint, build, unit tests (118), function tests
  (194), and 91 live specs (R2, video review, menus, platform). The R2 storage page rendered in the
  new shell with its breadcrumb.
- The trial merge was thrown away; nothing was pushed to the R2 branch.
- Whichever branch merges second needs no manual conflict resolution, as of this check.

## 7. Deviations from Figma (documented, with reasons)

- **D-1 Workspace switching.** Figma's workspace block shows a small "switch" icon. Switching stays on
  the "Switch workspace" button in the header (the Figma App header's own switcher, shown only when
  a person has more than one workspace). The sidebar block shows who and where you are, and is not
  a second switcher. Making the block itself the switcher would give two controls for one action.
  The "Platform-wide" tag stays under the platform workspace name: an accepted requirement with its
  own tests, which the Figma block does not show.
- **D-2 Breadcrumb on pages that already have one.** Figma moves every breadcrumb into the header.
  Six pages keep their in-page breadcrumb (course builder, quiz builder, organisation detail and
  review, request detail, video review detail), and the header does not repeat it. Why: those
  breadcrumbs have more levels and tested links, and one of them belongs to an R2-branch file that
  this work must not edit. Proposed resolution: move them into the header once R2 has merged, in one
  small follow-up.
- **D-3** The organisation dashboard's "Learners and courses" bar became the approved "Courses by
  status" donut.
- **D-4** Full-resolution photos could not be uploaded to Figma (network block); the app keeps the
  existing approved photo files.
- **D-5** Copy keeps the app's US spelling ("organization").

## 7a. Staging (Phase 3, 14 December 2026)

The redesign is live on staging:

- Commit `34da082` (same files as `69a2e4f`), Render deploy `dep-dcg3m1favr4c73c4oii0`.
- Real-platform checks are recorded in `docs/redesign/phase-3-completion-report.md`.
- Four visual defects found on staging are fixed in PR #88 (not yet deployed):
  - the quiz result score style;
  - the certificate ruler;
  - card padding on phones;
  - the phone top bar on Profile.
- The route statuses above stand. The Platform Admin pages were checked on staging with the owner's
  Platform Admin sign-in (1440, 768, 390); no defects found.
- Not checked on staging: an Instructor-only account (no such session was available).

## 8. Outstanding work

- PR #87 merged and live on staging (see 7a). PR #88 (staging fixes) waits for review and a later promotion.
- Follow-up after R2 merges: D-2 header breadcrumbs, and restyling the video review detail and
  video storage pages' own content.
- Staging: Platform Admin checks done. An Instructor-only sign-in check remains optional (see the Phase 3 report).

## How to reproduce the screenshots

The harness is not committed (it uses a local Chrome path). It lives in `e2e-audit/` on the working
machine: `CM3_9_SCREENSHOTS=1 SHOTS_DIR=<dir> SHOT_WIDTHS=1440,768,390 npx playwright test -c playwright.audit.config.ts`.
