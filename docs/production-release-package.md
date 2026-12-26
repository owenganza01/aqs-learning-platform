# Production release package

**Part A was run on 26 December 2026: `docs/production-results-2026-12-26.md`. Part B rows 2 to 5 were set up the same day, except the request form's value; the other rows are open.** The text below is the plan as approved.

Prepared 26 December 2026 by Claude. With the owner's approval, production was read on 26 December at about 10:13 UTC (read-only
queries and the public site; nothing changed). Results are in section 4. Each part needs its own written approval from the owner.

**Two separate decisions**
- **Part A, update production:** bring its database, two server functions and web app to the version tested on staging.
- **Part B, open to real people:** accounts, content, legal approval, backups. Part A does not open anything.

**Recommendation:** protect the `production` branch, then do Part A while production is still empty. With no people or courses in it, nothing can be
lost and going back is simple. Part B waits for its own list.

## 1. What changes in Part A
| Part | Now (read 26 December) | After |
|---|---|---|
| Web app, site `aqs-learning-s9bt` | `d70ccff` | `03780e7`, the commit staging runs |
| Database `aqs-production` (`pxefqjltxpbuofflyndf`) | 41 files, up to 0039 | 51 files, up to 0049 |
| Server functions | 14, from `1993a67` | `organisation-request` and `email-send` from `03780e7`; the other 12 stay |
| Settings, secrets, sign-in, scheduled jobs, security headers | as they are | no change |

The other functions load a shared file that changed, but only the invitation email's wording did, and only `email-send` writes that email.

## 2. Tested before writing this
| Check | Result | Evidence |
|---|---|---|
| The 41 files production has are unchanged since then | Identical | repository |
| Upgrade from 0039 to 0049 on an empty local PostgreSQL 17 | All ten applied, under 0.2 s each | sandbox |
| Undo of all ten, last first | Structure identical to before | sandbox |
| Applied again after the undo | Identical to the first time | sandbox |
| The local copy at 0039 against the counts recorded for production on 22 December | Same: 279 functions, 490 columns, 30 policies, 196 grants | sandbox against record |
| The local copy at 0049 against staging today | Same in all seven parts of the signature | staging, read only |
| CI on the promotion to staging (#192) | 16 of 16 | CI |

Not tested: these steps on production itself, a restore from a backup, and an upgrade of a database that already holds people's data.

## 3. The order matters
**Database, then functions, then web app, one straight after the other.**
- The new pages read fields that 0046 adds; without them, course pages fail. The old web app can stay up meanwhile: all 103
  database functions it calls still exist, and the ten files remove or rename nothing it uses (checked in the code, not by running it).
- "Request a workspace" needs the matching function. In between, sending a request shows an error and nothing is stored: the old function cannot give
  the new page its start token, and the new function asks the old page to send again. No request is lost silently, but keep the gap short.

## 4. Before starting (stop if any line fails)
| # | Check | Who |
|---|---|---|
| 1 | The `production` branch is protected (`docs/final-handover.md`, section 6, item 1) | Owner |
| 2 | Written approval that names each part of section 5 | Owner |
| 3 | The second developer holds merges until it is finished | Owner asks |
| 4 | Read only: the latest recorded migration is `20261221180000`, and 41 are recorded | Claude |
| 5 | Read only: `scripts/release/database-signature.sql` returns the "before" row in section 6 | Claude |
| 6 | Read only: counts of accounts, organizations, courses and workspace requests, as numbers only | Claude |
| 7 | Read only: note the function versions and the live web build, for the way back | Claude |

**If check 6 finds anything other than the owner's own accounts, stop.** Then a backup comes first (`docs/runbooks/backup-restore.md`): the free plan makes none, and
the export needs the database password, which only the owner may type.

**Read on 26 December 2026, 10:13 UTC (production evidence, read only)**
| Check | Result |
|---|---|
| 4 | Passes: 41 recorded, the latest is `20261221180000` |
| 5 | Passes: the signature equals the "before" row in all seven parts |
| 6 | Passes: 0 accounts, Platform Admins, organizations, courses, requests and files. Only four settings and log tables hold rows, 8 in all |
| 7 | Web build `index-B0khAZcp.js` of 22 December, 10:19 UTC. All 14 functions unchanged since 22 December |
| Scheduled jobs | Only the daily retention job is on: 4 runs, none failed. Email, certificates and YouTube are off |
| Sign-up | **On:** anyone can create an account with an email address, which must be confirmed. Google sign-in is off |

Repeat checks 4 to 7 just before the release. As it stands, no backup is needed first: there is nothing to lose.

## 5. Part A, step by step
**Step 1. Database.** Ten files from `03780e7`, one at a time, each in one transaction together with its history row. Each run refuses to start if the version is already
recorded or the one before it is missing. The file's checksum is compared before it is sent. On an error, that file leaves nothing behind: stop, do not go on.

| Step | File | Version | SHA-256 starts |
|---|---|---|---|
| 1 | `0040_access_check_plans` | `20261224120000` | `f93dff05bf7fc393` |
| 2 | `0041_uniform_refusals` | `20261224180000` | `bad4ebf0b31fb571` |
| 3 | `0042_publication_checklist` | `20261224200000` | `70db2d4792c3bef0` |
| 4 | `0043_reading_content` | `20261224230000` | `5c443ca4635290c7` |
| 5 | `0044_suspended_members` | `20261224231000` | `6f81c284eab27fd7` |
| 6 | `0045_profile_name_required` | `20261225120000` | `b003115e6c00a7c9` |
| 7 | `0046_course_facts` | `20261225180000` | `cdf6f6a48fc9e5ee` |
| 8 | `0047_decline_reason` | `20261226090000` | `57cd9860d1c0b7eb` |
| 9 | `0048_rename_organization` | `20261226100000` | `6d362c8b3911857d` |
| 10 | `0049_published_course_access` | `20261226120000` | `8f7164872962d534` |

After the tenth, compare the signature with section 6, and read the security advisor and the error log.

**Step 2. Functions.** Deploy `organisation-request`, then `email-send`, from `03780e7`, with "Verify JWT" off as now. Compare each bundle's checksum with staging's
(`aafde7baa97f…` and `d8de0bd57559…`). They match only if the files are uploaded in staging's folder layout (`supabase/functions/…`). Send no real request as a test.

**Step 3. Web app.** Create `release/production-2` at `03780e7`, so nothing merged later slips in. Open its pull request into `production`, wait for the checks, merge.
Render deploys by itself. Confirm in Render that the live deploy is the merge commit.

**Step 4. Check** (section 7), then write `docs/production-results-<date>.md` and merge it into `integration`.

Staging's last release took about 8 to 10 minutes for the checks and under a minute to go live after the merge.

## 6. Database signature
From `scripts/release/database-signature.sql`: read only, counts and checksums, no personal data. Any difference means stop and explain it first.

| | Functions | Columns | Tables | Policies | Constraints | Triggers | Grants |
|---|---|---|---|---|---|---|---|
| Before (0039) | 279 `7b3294bfae` | 490 `d90ff263c5` | 51 `cd775e9f20` | 30 `ef5ea18bc1` | 407 `4cc9075540` | 71 `86ab95b9b7` | 196 `42e8650ca8` |
| After (0049) | 287 `f202ec0299` | 494 `370469fd29` | 51 `cd775e9f20` | 30 `ef5ea18bc1` | 411 `ac241e1218` | 71 `86ab95b9b7` | 204 `88969a144b` |

It covers the application's own schemas and what visitors and signed-in people may use. It leaves out `service_role`, where production is known to differ
from staging on `public.profiles` (record of 22 December). The 22 December count of 95 triggers used another query.

## 7. Checks after Part A
| # | Check | Needs |
|---|---|---|
| 1 | Home, courses, sign-in, sign-up, help, legal pages and certificate check at 1280, 820 and 390 px: no errors, no automated accessibility findings | Nothing |
| 2 | Courses says there are none yet, and nothing from staging appears | Nothing |
| 3 | A signed-out caller is refused: tables, private functions, `invitations` and `media-url` (401) | Nothing |
| 4 | Security headers as before; no development pages | Nothing |
| 5 | "Request a workspace" opens without an error. If `AQS_REQUEST_HASH_SALT` is still unset, sending is refused: a known open item, not a fault of the release | Nothing |
| 6 | Database error log, function log and security advisor | Nothing |
| 7 | Learner, instructor and both kinds of admin | Accounts and a course, so these wait for Part B |

## 8. Way back
| If this goes wrong | Do this |
|---|---|
| A migration fails | Nothing of that file is kept. Stop; the old web app still works with the files already applied |
| The signature differs after step 1 | Do not deploy. Explain it, or undo the files in reverse order |
| A function misbehaves | Redeploy it from `1993a67`. With the new web app still live, "Request a workspace" then shows an error |
| The web app misbehaves | Render, the site, Deploys, roll back to `d70ccff`: it reuses the old build. Redeploy `organisation-request` from `1993a67` at once, or the old form cannot send |
| The database has to go back too | Web app and functions first. Then `supabase/rollbacks/` 0049 to 0040 in that order, each followed by removing its history row |

- **After a Render rollback, automatic deploys stay off** until someone turns them on again in the site's settings
  ([Render, Rollbacks](https://render.com/docs/rollbacks), read 26 December 2026). That page does not say whether static sites differ; if there is no rollback button, revert the merge
  in `production` instead.
- Undoing 0046 deletes subject, level, time and outcomes, and stops if a draft has been archived. On an empty database neither matters.

## 9. Part B: before real people use it
| # | Needed | Who | State |
|---|---|---|---|
| 1 | Legal and privacy approval of the published texts | Owner, legal adviser | Open |
| 2 | **New accounts on the public site.** It is public and email sign-up is on; nobody has used it yet. The rule is no real personal data before go-live. Recommendation: turn off "Allow new users to sign up" in Supabase Auth now, and on again briefly when the two admin accounts are created | Owner | Off since 26 December |
| 3 | Steps for rows 3 to 5: `docs/runbooks/production-sign-in-setup.md`. Email: Gmail set-up for sign-in emails; the secrets `GMAIL_SMTP_APP_PASSWORD`, `EMAIL_SEND_SECRET`, `CERT_GENERATE_SECRET`, `AQS_REQUEST_HASH_SALT`; then the three jobs switched on | Owner enters the values, Claude checks | Set up on 26 December; the email and certificate jobs are on. A sign-in email reached an inbox. Open: one of AQS's own emails, and `AQS_REQUEST_HASH_SALT` at launch |
| 4 | Google sign-in for production. Without it, instructors and organization admins cannot accept invitations | Owner | On since 26 December |
| 5 | Two Platform Admins (`docs/runbooks/production-setup.md`, section 7) | Owner | Done on 26 December |
| 6 | Plan and backups: the free plan has no automatic backups and pauses after about a week without use. A paid plan costs money | Owner decides | Open |
| 7 | One rehearsed restore | Claude with the owner | Open, after 6 |
| 8 | Outside testers reach the pass mark on staging (`docs/tester-guide.md`) | Owner | Open |
| 9 | Independent security review | Owner | Open |
| 10 | A support address and two tutorial videos that show AQS | Owner | Open |
| 11 | The 14 courses: which organization owns them, who sees them, the 60 to 75 minute estimates, and the 105 unfinished questions. Loading them needs its own package | Owner decides, then Claude | Open |
| 12 | Every role's journey on production with invented data, then removing that data | Claude with the owner | After 3 to 5 and 11 |
| 13 | Written go-live approval | Owner | Last |

YouTube, R2 video storage, the request form's security check and a custom domain can come later.

## 10. Approval wording for Part A
> I approve Part A of the production release package for `aqs-production` and `aqs-learning-s9bt`: the read-only checks in section 4, migrations 0040 to 0049, deploying
> `organisation-request` and `email-send`, creating `release/production-2` at `03780e7`, and merging its pull request into `production` once its checks are green.
> If a check fails, stop and tell me; you may use section 8.

Say separately whether the review requirement may be bypassed for that one pull request.
