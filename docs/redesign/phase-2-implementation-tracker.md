# Redesign Phase 2: frontend implementation tracker

Branch: `fe/redesign-phase-2` (from `integration` 28973a8). Not merged, not deployed. No backend,
schema, migration, Edge Function or infrastructure change. The R2 branch (`be/0032-r2-youtube`) and
its ten frontend files were not touched.

Design source: Figma file `u78ANLKeZMv0FNLXOIcqqN` ("AQS — Complete Platform Redesign").

Evidence labels: **repository** (code in this branch), **mocked** (Playwright with the mocked
Supabase API), **sandbox** (local build, lint, unit tests). Nothing here is staging or production
evidence.

## Test results (latest)

| Check | Before the redesign | After | Evidence |
|---|---|---|---|
| `npm run lint` | clean | clean | sandbox |
| `tsc -b` | clean | clean | sandbox |
| `npm run build` | passes | passes | sandbox |
| `npm run test:unit` | 105 passed | 114 passed, 0 failed (9 new) | sandbox |
| `npm run test:e2e` (previews) | 492 passed | 492 passed (491 on 7b416f8; the stat-strip test was rewritten for the new design and then passed 16/16 in its spec) | mocked |
| `npm run test:e2e:live` | 497 passed | 497 passed on 7b416f8 | mocked |

No test was deleted or skipped. Assertions that checked old colour or type values were changed to the
new approved token values (same strength: exact RGB values). The organisation-detail statistics test now checks
the status strip (one layer, no outer card, rules between figures) instead of one bordered card per figure. The 8-2 course-picture test now checks
the approved cover (theme, colours, 21 ticks, clay dot, size) instead of the initials it replaced.

Known flaky test: `live-archive.spec.ts:83` timed out once with 3 workers on 2 CPU cores; it passes
alone (5/5) and in the 2-worker runs.

## Status by area

Categories: Complete · Partially implemented · Not implemented · Blocked · Requires manual intervention · Other outstanding work.

"Complete" here means: the screen uses the redesigned shared system, it was screenshotted at 1440,
768 and 390 px and compared with its Figma frame, and the suites covering it pass. Shared deviations
D-1 to D-3 (below) apply to every workspace route.

### Public and authentication (19)

| Route | Status | Notes |
|---|---|---|
| `/` | Complete | Hero on paper, serif display, photo and network animation kept; course cards use the approved cover. |
| `/get-started` | Complete | Improved usage-selection page: three whole-card choices. |
| `/request-workspace` | Complete | Section-based form (01–07), grouped review. |
| `/catalog` (signed out) | Complete | Serif title 48/40/32. |
| `/courses/:courseId` | Complete | Serif hero title; cover artwork. |
| `/sign-in`, `/sign-up`, `/forgot-password` | Complete | Ink panel, serif headline, photo (sign-up now shows the photo, not a placeholder). |
| `/reset-password`, `/auth/callback` | Partially implemented | Same AuthLayout; not screenshotted (needs a recovery or callback session in the harness). |
| `/invite`, `/invite/:token` | Partially implemented | Photo added, serif title; `/invite` fragment screenshotted, `/invite/:token` states not. |
| `/verify-certificate` | Complete | |
| `/about`, `/contact`, `/help` | Complete | Paper hero band. |
| `/terms`, `/privacy`, `/cookies` | Complete | Paper hero band. |
| `/access-denied`, `/session-expired`, `*` | Complete | |

### Learner workspace (10)

| Route | Status | Notes |
|---|---|---|
| `/learn` | Complete | Serif greeting (as Figma), status-strip figures, cover artwork. |
| `/my-courses`, `/catalog` (signed in), `/profile`, `/certificates` | Complete | Inter SemiBold 32 titles. |
| `/certificates/:certificateId` | Partially implemented | Styled by shared components; not screenshotted. |
| `/learn/courses/:courseId/lessons/:lessonId` | Complete | Light outline, clay eyebrow, serif title, white focus page. |
| `/learn/courses/:courseId/quizzes/:quizId` | Complete | |
| `/learn/courses/:courseId/complete` | Complete | Serif 40 heading. |
| `/home` | Complete | Redirect only. |

### Teaching Studio (8)

| Route | Status | Notes |
|---|---|---|
| `/o/:orgSlug/teach`, `courses`, `learners` | Complete | |
| `courses/:courseId` | Complete | Ink-underline tabs. Video section unchanged (R2 branch file). |
| `courses/:courseId/preview` | Complete | |
| `courses/:courseId/preview/:lessonId` | Partially implemented | Same lesson layout; not screenshotted separately. |
| `courses/:courseId/quizzes/:quizId` | Complete | |

### Organization workspace (6)

| Route | Status | Notes |
|---|---|---|
| `/o/:orgSlug/manage` | Complete | Status strip, donut, tables. |
| `members`, `invitations`, `certificates`, `settings` | Complete | |
| `courses` | Complete | Shares the Studio course list. |

### Platform admin (14)

| Route | Status | Notes |
|---|---|---|
| `/admin`, `organizations`, `organizations/new`, `organizations/:orgId`, `reports`, `users`, `courses`, `requests`, `video-reviews` | Complete | Donuts on the overview. |
| `organizations/:orgId/review`, `requests/:requestId` | Partially implemented | Shared components; not screenshotted. |
| `video-reviews/:submissionId` | Partially implemented | Page is an R2-branch file: not restyled beyond shared components, on purpose. |
| Video storage page | Not implemented | Exists only on the unmerged R2 branch; not part of the live app. |

## Shared components

| Component | Status |
|---|---|
| Tokens (colour, type, shadows, control height), fonts (Source Serif 4, IBM Plex Mono, self-hosted, OFL) | Complete |
| Logo mark, wordmark, favicon | Complete |
| App shell (light sidebar, inset panel, 64 px header, drawer below 1024 px) | Partially implemented (D-1, D-2) |
| Buttons, form fields, badges, banners | Complete |
| Tabs (underline: ink, count pills) | Complete |
| Table (Figma paddings, card rows below 1024 px) | Complete |
| Status strip (StatCard) | Complete |
| Empty state | Complete |
| Donut chart (with table alternative), bar chart (track only for percentages) | Complete |
| Course cover (4 themes) | Complete |
| Dialog, toast, skeleton | Complete (token colours; structure already matched) |
| Animations (landing network, state entrances; reduced-motion respected) | Complete (kept as they were) |

## Deviations (documented, not silent)

- **D-1** The workspace identity block stays in the header, not at the top of the sidebar as in
  Figma, to avoid showing it twice and to keep the existing switcher behaviour and its tests.
- **D-2** The Figma breadcrumb in the shell header is not built; pages that had their own breadcrumb keep it.
- **D-3** Organisation-dashboard "Learners and courses" bar chart became the approved "Courses by status" donut.
- **D-4** Full-resolution photos could not be uploaded to Figma (network block); the app keeps the existing approved photo files.
- **D-5** Get-started copy uses the app's existing US spelling ("organization").

## Other outstanding work

- Screenshot the partially implemented routes above (they need harness mocks for their data).
- A full Figma-to-app pixel comparison per state frame (loading, error, being-set-up) was done for the
  dashboards only.
- Owner review of this branch, then a pull request with the template and CI. Nothing is merged or deployed.
