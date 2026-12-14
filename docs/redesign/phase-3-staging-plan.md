# Redesign Phase 3: staging deployment plan and real-platform checklist

Prepared 14 December 2026. **Nothing here has been deployed or promoted.** The deployment waits for the
owner's written approval: "I approve deploying 69a2e4f to staging."

## 1. What would be deployed

| Item | Value |
|---|---|
| Commit | `69a2e4f` (merge of PR #87 into `integration`) |
| Tree | identical to `119f922`, the reviewed head of PR #87 |
| Target | Render static site `aqs-learning-staging` (`srv-dbjoage7bikc73838tpg`), https://aqs-learning-staging.onrender.com |
| Branch the site follows | `feature/first-release`, auto-deploy on every commit |
| Live today | deploy `dep-dccbftek1f9s73a7h1dg`, commit `3c51ead` (9 Dec, PR #82) |

What reaches staging compared with today (`feature/first-release` → `integration`):

- PR #87: the redesign (frontend only: `src/`, `public/`, `e2e/`, `e2e-live/`, `tests/unit/`, `docs/redesign/`).
- PR #83: the invitation message after a revocation (three lines in `LiveOrgInvitations.tsx`, with its test).
- PR #84: agent handover documents (`AGENTS.md`, `CLAUDE.md`, `docs/agent-handoff.md`); no effect on the site.

No other change. A trial merge of `integration` into `feature/first-release` has no conflicts, and its
result is exactly the `integration` tree, so the site would be built from the same files as `69a2e4f`.

## 2. Impact

- **Database:** none. Staging has migrations 0001–0031 and 0033; the repository has the same list
  (0032 is not in it). The redesign adds no table, function, RPC call or query. `src/live/data`,
  `api.ts`, the Supabase client and the generated types are unchanged.
- **Edge Functions, Auth, Vault, scheduler:** none.
- **Render configuration:** none. `render.yaml` is unchanged. The three environment variables
  (`VITE_DATA_MODE`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) stay as they are.
- **Security headers:** unchanged. New fonts and photos are self-hosted (`'self'`); no new external
  host is used, so the Content-Security-Policy still allows everything the redesign loads.
- **Production:** there is no AQS production service. The other two services in the Render
  workspace (`Personal_Website`, `Owen_Ganza_Portfolio`) are unrelated and are not touched.
- **Cost:** none. Free static site, same build.

## 3. Promotion path (the existing one)

Staging has always been updated by merging a pull request from `integration` into
`feature/first-release` (PRs #47, #67, #74, #82). That PR already exists: **#86**, opened by Franco on
9 December with `integration` as its head. Because its head is the branch itself, #86 now carries
`69a2e4f`, the redesign included.

Steps after approval:

1. Update #86's title and description to name #87 (it still says "#83, #84").
2. Wait for CI on `69a2e4f` to be green (all three jobs).
3. Get the one approving review the "Release branches" ruleset requires on `feature/first-release`
   (Franco or the owner). Do not bypass it.
4. Merge #86 with a merge commit. Render starts the build by itself (about 1–2 minutes).
5. Watch the deploy until it is `live`, then run section 5.

If #86 should not be reused, the same can be done with a fresh PR from `integration` to `feature/first-release`.

## 4. Rollback

The site is static, and the database does not change, so rolling back only restores the old files.

- **Fastest (Render, about 1 minute):** in the Render dashboard for `aqs-learning-staging`, open
  Deploys, pick `dep-dccbftek1f9s73a7h1dg` (commit `3c51ead`, 9 Dec) and choose **Rollback**.
  Auto-deploy stays on, so the next commit to `feature/first-release` would deploy again; to keep
  the rollback, follow it with the git step below.
- **Lasting (git):** open a PR into `feature/first-release` that reverts the merge commit of #86
  (`git revert -m 1 <merge sha>`), get the required review, merge. Render then builds the old files.
- **Check after a rollback:** the landing page loads the bundle `/assets/index-Aq2MEZ_Q.js` (recorded
  on 14 Dec before the deployment) and has no serif headings. Sign-in still works.

Rollback triggers: a page that does not load, a broken sign-in, a workspace that shows the wrong
data or someone else's data, a security header missing, or any critical workflow in section 5 failing.

## 5. Real-platform checklist (staging, after the deployment)

This is the real application against the real staging database, not the mocked tests. Use the
existing accounts and synthetic "ZZ" data only:

- **PA:** the owner's Platform Admin account.
- **U1:** Org Admin of ZZ Test Org A.
- **U2:** Learner in Org A and Instructor in Org B.
- **U3:** Org Admin of Org B and Learner in Org B.
- **Outsider:** a signed-in learner with no organisation.

Rules for every check:

- Sign-ins are typed by the account owner, never by Claude.
- Create no new real users and send no real emails (no invitations to real addresses, no password
  reset to a real inbox, unless the owner asks).
- Change no important staging data. Where a check needs a write, use a "ZZ" draft or skip it.

Widths: desktop 1440, tablet 768, phone 390 (the built-in browser's size presets).

### 5.1 Before signing in (public)

- [ ] Landing: paper hero, serif headline, photo and network animation, course covers, paper footer. No console errors. The security headers are present (check one response).
- [ ] Get started: three cards, each card clickable.
- [ ] Request a workspace: sections 01–07 render; validation messages show. **Do not submit** (it emails AQS).
- [ ] Catalog and a course page (ink hero). Staging may have no public course; then the empty state.
- [ ] Sign in, Sign up, Forgot password: ink panel and photo, all three methods shown (Google, email and password, LinkedIn).
- [ ] Verify a certificate: the form and a "not found" answer for a made-up ID.
- [ ] About, Contact, Help, Terms, Privacy, Cookies, Access denied, Session expired, a missing page.
- [ ] All of the above at 768 and 390: menu, no sideways scrolling.

### 5.2 Platform Admin (PA)

- [ ] Sign in, then land on the platform overview: workspace block "AQS Platform / Control Center", Platform-wide tag, breadcrumb "Control Center / Overview".
- [ ] The status strip figures match the organisations and courses that really exist. Both donuts agree with their tables, and the shares add up to 100%.
- [ ] Organizations, one organisation's page, Workspace requests, Support lookup (open only, no lookup), Courses, Video reviews, Reports.
- [ ] Workspace switcher lists the person's workspaces; switching changes the shell colours and names.
- [ ] PA opens an organisation's Teaching Studio or Organization workspace URL and gets "You don't have access".
- [ ] Mobile top bar and drawer at 768 and 390.

### 5.3 Organisation Admin (U1, Org A; then U3, Org B)

- [ ] Dashboard: status strip, invitations donut, courses table and people card show Org A only.
- [ ] Members (tabs and counts), Invitations and domains (open only; no new invitation), Certificates, Organization details.
- [ ] Isolation: U1 opens Org B's manage URL and gets "You don't have access". U3 does the same with Org A.
- [ ] Switch to the Teaching Studio, where the account has one.

### 5.4 Instructor (U2 in Org B)

- [ ] Studio dashboard, Courses, Learners (the progress bars keep their width on phones).
- [ ] Course builder: open an existing ZZ course; tabs; lesson editor.
  - Editing is allowed only on a ZZ **draft**: change one word and change it back.
  - Published courses stay frozen.
- [ ] Preview as learner and lesson preview: nothing is recorded.
- [ ] Quiz builder: open; settings and questions show. Save only on a ZZ draft.
- [ ] Isolation: U2 opens Org A's Teaching Studio URL and gets "You don't have access".

### 5.5 Learner (U2 in Org A; U3 in Org B; the outsider)

- [ ] Dashboard: greeting, continue-learning card with cover, My courses.
- [ ] My courses (sort and tabs), Courses (signed in).
- [ ] Open a lesson: light outline, progress arc, Mark as done. Marking a lesson done is a small, allowed write; note which one.
- [ ] Take a quiz only where attempts are not used up for a real check; otherwise open it and stop.
- [ ] Completion page (complete or "not complete yet").
- [ ] Certificates list and one certificate's page. Download only if one exists; it is a signed link, not an email.
- [ ] Profile: name and organisations; do not change the name.
- [ ] Outsider: Org A's private course URL shows "We couldn't find that page". `/admin` and Org A's manage URL show "You don't have access".

### 5.6 States

- [ ] Loading skeletons appear on a slow load (use the browser's slow network, or watch the first load).
- [ ] Empty states: e.g. a tab with nothing in it, Video reviews with no submissions.
- [ ] Error state: switch the browser offline on one page. The offline banner and "Try again" appear, and the page recovers when back online.
- [ ] A success message after a harmless action (e.g. Mark as done).

### 5.7 Sign-in and session

- [ ] Each method that the account uses (Google; email and password) lands on the right workspace.
- [ ] Sign out from the account menu returns to the landing page; Back does not show the workspace.
- [ ] Password reset: only up to "Check your email", for a ZZ address that does not exist (no email is sent to a real inbox), unless the owner wants a full reset on their own test account.

Record per check: pass or fail, width, account, and a screenshot of any failure. Any failure in 5.2–5.5
isolation, sign-in or a page not loading is a rollback trigger (section 4).

## 6. Pre-deployment checks (mocked, not staging)

Run on `69a2e4f`; results are in the Phase 3 report. These are local and CI checks against a mocked
Supabase API: they show that the code works, not that staging works.
