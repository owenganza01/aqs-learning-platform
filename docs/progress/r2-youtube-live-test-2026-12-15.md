# R2 → YouTube live journey on staging, 15 December 2026

**Evidence label: staging evidence** (aqs-staging, `txpaszokduxewyojrnmq`; site `aqs-learning-staging.onrender.com`). Real Cloudflare R2, real YouTube Data API, real AQS channel. Synthetic "ZZ" data only. No production system was touched.

## People and roles (D39: the submitter never reviews)

| Role | Account | How it got the role |
|---|---|---|
| Submitting Instructor | Franco's second Google account (`26b43a47-…`) | Active Instructor membership in ZZ Test Org B, added by plain SQL insert on 15 Dec (synthetic setup; undo: delete its `membership_roles` and `organization_memberships` rows) |
| Independent Platform Admin reviewer | `manz…@gmail.com` (`f363e045-…`) | Granted by the owner (F6, audited SQL), verified 15 Dec |

Franco signed in to each account himself. Claude never entered a credential.

## Test course

"ZZ R2 YouTube Test Course" (`ebcb9d9f-…`, slug `zz-r2-youtube-test`): public, draft, ZZ Test Org B. One module with three video lessons: A (happy path), B (withdrawn path), C (rejected path). Synthetic clips: colour bars and tone, 18 s, 720p, 6.9–8.1 MB.

## Results

| # | Check | Result |
|---|---|---|
| 0 | Storage self-test on `/admin/youtube` | 10/10 passed (upload, read-back hash, delete, gone, anonymous refused, bucket listing refused, other bucket refused, own list, CORS allowed origin 204, other origin 403) |
| 1 | Instructor submits A (7,202,290 B) | Progress bar ran. `storage_backend = r2`, `r2_uploaded_at` set, size equals the file, status `submitted`. Anonymous GET of the object: 400 |
| 2 | Withdraw path (B v1) | Withdrawn in the app. Status `withdrawn`; R2 file kept until the keep period |
| 3 | Interrupted upload (C v1) | A page reload mid-upload left status `uploading`. The app offered to resume with the same file. **Defect D-1** (below) when a different file was chosen |
| 4 | Access controls, UI | The Instructor sees "You don't have access" on `/admin/video-reviews` and `/admin/youtube` |
| 5 | Access controls, database (as each user, rolled back) | Instructor start review: refused 42501. Instructor decide: refused 42501. Learner R2 preview: refused. Instructor preview of own: refused. **Admin reviewing a submission recorded as their own: refused, "you cannot review or verify your own submission (D39)".** Admin reviewing another's: allowed. Instructor retry: refused 42501 |
| 6 | Gate 1 preview | Signed R2 link (`…r2.cloudflarestorage.com`, `X-Amz-Signature`). The video loaded: 1280×720, 18 s |
| 7 | Gate 1 approve A | `content_review_started_at` 19:42:12, `content_decided_at` 19:42:23 UTC. Reviewer ≠ submitter |
| 8 | Gate 1 reject C v2 | Status `rejected`, reason stored. The Instructor sees "Rejected" and "Reason from AQS: …" |
| 9 | Worker transfer of A | Job claimed within a minute. All 7,202,290 bytes sent; YouTube id `aivL7JzIte8`; `processing` then `ready` at 19:46:01 UTC |
| 10 | Unlisted on the AQS channel | The worker confirmed `privacyStatus = unlisted` and channel `UCO4sXOHA80gOEoZfMg5l7_w`. YouTube's watch page reports `isUnlisted: true`. The video is absent from the channel's public list. oEmbed: author "AQS Learning", `@AQSLearning`. Not checked in YouTube Studio (the owner's account) |
| 11 | R2 deleted after YouTube confirmed | `r2_deleted_at` 19:46:01.504, 0.3 s after `ready`. The preview is then refused (see D-3) |
| 12 | Gate 2 | "Use this video below", then the technical check: `found`, channel match `true` (after setting `AQS_YOUTUBE_CHANNEL_URL`, below). Six confirmations, each with a note naming its evidence. Attached at 19:48:48 UTC. Status `published`, `is_master` true |
| 13 | Playback | "Preview as learner" embeds `youtube-nocookie.com/embed/aivL7JzIte8`; it played (0:03 of 0:18) |
| 14 | Cleanup of rejected/withdrawn files | **Artificial step:** the three rejected/withdrawn rows' `content_decided_at`/`updated_at` were backdated 8 days by SQL, so the 7-day keep period had passed. The next worker run (19:51) deleted all three: `cleaned: 3, cleanupFailed: 0`. `r2_cleanup_batch` then returned nothing |
| 15 | Failure and retry (B v2, 8,412,857 B) | **Artificial failure:** right after approval, the queued job (0 attempts, 0 bytes) was set to `failed` by SQL. The review page showed "The transfer to YouTube stopped: …" with **Try the YouTube transfer again**. While failed, the file was kept (not in the cleanup batch). Retry requeued it. Retry while queued and retry of a published video were refused (22023). The next run sent all 8,412,857 bytes once: one YouTube id `3kLWc_xRi74`, `ready` at 20:09:00 UTC, R2 deleted 0.4 s later. Watch page `isUnlisted: true`, author `@AQSLearning`. The job's attempts stayed 0, with no duplicate upload. Left approved and transferred, not attached |
| 16 | Worker health | `aqs-youtube-upload` every minute, HTTP 200. No failed runs in the hour of the test |

Disconnect and reconnect (runbook §10 step 7), completed 16 Dec (staging evidence):

| # | Step | Result |
|---|---|---|
| 17 | Disconnect (15 Dec, after migration 0034 fixed D-4) | Not connected; token reference cleared; `youtube.disconnect` audited |
| 18 | Approve C v3 while disconnected | Worker idle ("the AQS YouTube channel is not connected"); job queued, 0 attempts, 0 bytes; R2 file kept |
| 19 | Google OAuth app published (16 Dec, `docs/runbooks/youtube-oauth-publishing.md`); owner reconnected the channel (`youtube.connect` 20:03:58 and 20:05:42 UTC) | `/admin/youtube`: Connected, AQS Learning (`UCO4sXOHA80gOEoZfMg5l7_w`) |
| 20 | Next worker runs | C v3 job `ready` at 20:07:00 UTC, YouTube `Cb-UX4Egfnk`, attempts 0, no error. R2 copy deleted at 20:07:01.37 (0.4 s later). No job queued, uploading or failed |
| 21 | Unlisted | The worker refuses anything not `unlisted` (`worker.ts`: PermanentError). From outside: oEmbed 200 with author `@AQSLearning` (so not private), and absent from the channel's public feed (so not public) for all three test videos |
| 22 | Admin review page of C v3 (release `ea08a41`) | D-2 wording ("automatically") and D-3 message ("The stored copy was deleted after the transfer to YouTube (video Cb-UX4Egfnk).") shown; no dead preview button |
| 23 | 7-day check | Token issued 16 Dec 20:05 UTC under "In production". Check after 23 Dec that the worker still reports connected |

## Configuration change made during the test (staging)

`AQS_YOUTUBE_CHANNEL_URL = https://www.youtube.com/@AQSLearning` was added to the Edge Function secrets. This is a public address, not a secret. Without it, `youtube-verify` answered "This service is not configured", so gate 2 could not run. The value is the author address YouTube's oEmbed returns for the channel, compared exactly (owner decision, 4 Nov). Undo: delete the secret. Production needs the same setting (`docs/runbooks/production-setup.md` already lists it).

## Defects found

| Id | Severity | Finding | Status |
|---|---|---|---|
| D-1 | Medium (no data risk) | Resuming an interrupted upload with a **different** file uploads it in full. The server then refuses it for its size, and the app **withdraws** the submission, so the instructor must start again | Fixed in the frontend: the name and size are compared before any upload, the submission stays open, and a clear message is shown. Regression test added |
| D-2 | Low (wording) | For R2 submissions, gate 2 says "Upload to YouTube by hand", although AQS uploads automatically | Fixed: the subtitle says the upload is automatic. Test added |
| D-3 | Low | After the transfer, "Open the preview" is still offered; the R2 copy is gone, and the button answers "You do not have permission to do that" | Fixed: the page says the stored copy was deleted after the transfer, naming the YouTube video. Test added |

All three fixes fail their new tests on the old code and pass with the fix (repository evidence). They are in their own pull request into `integration`. They are not yet deployed to staging.

## Data left on staging (all synthetic)

- 16 Dec: C v3 transferred (`Cb-UX4Egfnk`), approved, not attached. Three Unlisted test videos on the channel: `aivL7JzIte8` (attached), `3kLWc_xRi74`, `Cb-UX4Egfnk`.
- 16 Dec: Franco's temporary Platform Admin revoked (audited) and the second account's Org Admin role removed. Its Instructor and Learner roles in ZZ Test Org B stay as test fixtures (it owns the test course, submissions and certificate).

- The course, its three lessons, and five submissions (A published; B v1 withdrawn; B v2 approved and transferred; C v1 withdrawn; C v2 rejected).
- Two Unlisted test videos on the AQS channel: `aivL7JzIte8` (A) and `3kLWc_xRi74` (B v2). Delete them in YouTube Studio when no longer wanted; A is attached to the ZZ lesson.
- The Instructor role for Franco's second account in ZZ Test Org B.

## Test shortcuts versus normal behaviour

Each shortcut was run by SQL as `postgres` on staging, on ZZ rows only. None exists in the application, and none is possible for any application user (the tables are in the `private` schema or protected by RLS and security definer functions).

| Shortcut | Why | What happens normally (and in production) | Effect on the evidence |
|---|---|---|---|
| Franco's second account made Instructor, later also Org Admin and Learner, in ZZ Test Org B, by inserting `organization_memberships` and `membership_roles` rows | A submitter other than the reviewer, and the four roles from two Google accounts | People join through an invitation or company-domain admission. Roles are granted by an Org Admin or Platform Admin in the app, and audited | None: the role checks read the same rows either way |
| `content_decided_at` / `updated_at` of three rejected/withdrawn rows backdated 8 days | Trigger the 7-day keep period now | The worker's cleanup deletes rejected, changes-requested, withdrawn and superseded files 7 days after the decision (`r2_cleanup_batch`, `p_keep_days = 7`) | Only the date was moved. The cleanup query, the worker, the R2 deletion and the mark-deleted call ran unchanged |
| A queued upload job set to `failed` right after approval | Produce a failure without breaking the channel | Jobs fail on their own after YouTube or R2 errors. Permanent errors (wrong channel, not Unlisted) fail at once; temporary errors retry with backoff, then fail | Only the starting state was artificial. The admin's retry button, the retry refusals and the re-upload were real |
| `AQS_YOUTUBE_CHANNEL_URL` added on staging | `youtube-verify` (gate 2 technical check) was not configured | A required setting for every environment that runs gate 2 (now in the production runbook) | A real configuration fix, not a shortcut |
| Disconnect via the app after migration 0034 | Test the disconnected path | Same | No shortcut |

Nothing in production needs or allows any of these steps. Undo on staging: delete the three test role rows (`26b43a47-…` in ZZ Test Org B); the dates are historical only.
