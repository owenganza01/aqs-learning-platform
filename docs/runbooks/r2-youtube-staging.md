# R2 temporary storage and automatic YouTube upload: staging setup (migration 0032)

Staging only (`aqs-staging`, ref `txpaszokduxewyojrnmq`; site `https://aqs-learning-staging.onrender.com`).
Production is out of scope: none of these steps is run against any other project.
Synthetic "ZZ Test" data only. No paid service: Cloudflare R2 (free tier), Google Cloud (free), the YouTube Data API (free quota).

**Credentials rule.** The R2 keys, the Google OAuth client secret and the worker secret are typed only into the Supabase dashboard
(**Edge Functions → Secrets**) by the person who holds them.
They never go into chat, GitHub, Render, a file in Git or a shell history.
Nothing in this runbook asks anyone to send a credential.

## Status on 15 December 2026 (checked by Claude)

| Item | State | Evidence |
|---|---|---|
| Cloudflare account, R2, bucket `aqs-staging-video-uploads`, R2 API token | Done by the owner | Owner, 15 Dec |
| R2 values in Supabase Edge Function secrets | All four entered (account ID and bucket by Claude, the two keys by the owner, 15 Dec) | Staging secrets page |
| YouTube values in Supabase | `YOUTUBE_CHANNEL_ID` (`UCO4sXOHA80gOEoZfMg5l7_w`, channel "AQS Learning", @AQSLearning) and `YOUTUBE_CLIENT_ID` entered by Claude (digests checked). `YOUTUBE_CLIENT_SECRET` entered by the owner. `YOUTUBE_UPLOAD_SECRET` is created at deployment (§8) | Same page |
| Bucket CORS rule | Not confirmed: the Cloudflare dashboard needs a sign-in in Claude's browser, and the bucket host is outside Claude's network | The storage check (§6, checks 9 and 10) now confirms it after deployment |
| Google Cloud | Project `aqs-learning-local`. YouTube Data API v3 **enabled** (15 Dec). OAuth client **"AQS YouTube channel connection (staging)"** (Web), redirect URI exactly `https://txpaszokduxewyojrnmq.supabase.co/functions/v1/youtube-connect`. The channel owner `ganzaowen23@gmail.com` added as a test user | Google Cloud console |
| Consent screen | External, **Testing**. Google expires refresh tokens for Testing apps after 7 days, so the channel must be reconnected weekly until the app is published (owner decision: publishing also lets any Google account use Google sign-in on staging, not only the test users) | Google Auth Platform → Audience |
| Migration 0032 | **Applied** 15 Dec (owner approval of `00b976d`), from the file at that commit (SHA-256 `dd748a12…` checked in the transaction), recorded as `20261213120000`. Existing data unchanged (46 tables, 410 rows, identical fingerprint) | SQL checks §1 |
| Edge Functions `r2-upload`, `youtube-connect`, `youtube-upload` | **Deployed** 15 Dec (version 1 each; bundles of the files at `00b976d`). Smoke tests: 401 without sign-in; 503 until the worker secret exists; connect callback redirects to `/admin/youtube` | `net.http_*` from SQL |
| Worker secret and schedule (§8) | Vault `aqs_youtube_upload_secret` created; cron `aqs-youtube-upload` (every minute) active. **Owner copies the Vault value into `YOUTUBE_UPLOAD_SECRET`** | cron.job |
| Advisors after 0032 | No new kind of finding; 132 signed-in functions, all on the `900_api_exposure` allowlist; 3 new private tables with no client access | get_advisors |
| Website (`VITE_VIDEO_STORE=r2`, CSP with the R2 host) | Waits for PR #66 to be merged and promoted to `feature/first-release` | — |

## What runs where

| Part | Where | What it holds |
|---|---|---|
| Video file before YouTube | Cloudflare R2 bucket `aqs-staging-video-uploads` (private, Standard class) | `videos/<course>/<submission>/v<version>`, deleted after YouTube confirms |
| Metadata, permissions, states, jobs | Supabase (migration 0032) | `video_submissions.storage_backend/r2_*`, `private.youtube_upload_jobs`, `private.youtube_connection` |
| The channel permission (refresh token) | Supabase Vault, secret `aqs_youtube_refresh_token_<random id>` | written only by `youtube_connect_complete` |
| Signed links, R2 self-test | Edge Function `r2-upload` | uses the R2 keys; returns links and pass/fail only |
| Channel connection | Edge Function `youtube-connect` | Google consent and callback |
| Upload worker | Edge Function `youtube-upload`, run by pg_cron job `aqs-youtube-upload` | uploads Unlisted, confirms, deletes the R2 copy |

The R2 source is deleted only after YouTube reports the video **processed**, **Unlisted**, and on the **configured AQS channel**.
When processing fails, the R2 file is kept.
Gate 2 (D39) is unchanged: a Platform Admin who is not the submitter confirms the video in YouTube Studio and attaches it.
The reviewing admin runs the technical check at gate 2, as before; the worker only reports the video id it confirmed.

**Known limitation (master re-attach).** The 0019 master re-attach needs the master file in Supabase Storage. An R2 submission's file is deleted once YouTube has it, so its master cannot be re-attached that way.
To replace a published R2 video, submit a new version: it goes through both gates again.

## Order

1. Backup, then apply migration 0032 (§1).
2. Deploy the three Edge Functions (§2).
3. Enter the Edge Function secrets (§3). R2 values first; YouTube values when the Google client exists (§5).
4. Set the R2 bucket's CORS rule (§4).
5. **Connectivity check** from the deployed function (§6). Stop here if any check fails.
6. Google Cloud OAuth client and channel connection (§5, §7).
7. Worker secret and pg_cron schedule (§8).
8. Switch the staging site to R2 uploads (§9). Then run the end-to-end journey (§10).

Steps 1, 2, 7 and 8 need the staging dashboard or CLI access. Steps 3, 4 and 6 also need the credential holder.

## 1. Backup and migration

**Before:**
- Take a backup (`docs/runbooks/backup-restore.md`).
- Record its time in the handoff.
- Confirm the owner's approval of 0032 for staging is recorded on PR #66, or on this work's pull request.

**Apply:**
- In the SQL editor, run the whole of `supabase/migrations/20261213120000_0032_youtube_r2_upload.sql`.
- Then record the version:
  `insert into supabase_migrations.schema_migrations (version, name) values ('20261213120000', '0032_youtube_r2_upload') on conflict do nothing;`
- Never use `supabase db push` or `supabase link`.

**Check:**
```sql
select count(*) = 4 from information_schema.columns
 where table_schema = 'public' and table_name = 'video_submissions'
   and column_name in ('storage_backend', 'r2_key', 'r2_uploaded_at', 'r2_deleted_at');
select to_regclass('private.youtube_upload_jobs') is not null, to_regclass('private.youtube_connection') is not null;
```
Both should return true.

**Rollback:** `supabase/rollbacks/0032_youtube_r2_upload.rollback.sql`.
- Read its header first: stop the pg_cron job, export, and withdraw R2 submissions that are not yet published.
- It was verified in the sandbox: the schema fingerprint and dump are identical to a database that never had 0032.

## 2. Deploy the Edge Functions

From a checkout of this branch, on a machine where the Supabase CLI is signed in:
```bash
npx supabase functions deploy r2-upload youtube-connect youtube-upload --project-ref txpaszokduxewyojrnmq
```
`supabase/config.toml` sets `verify_jwt = false` for all three:
- `r2-upload` and `youtube-connect`'s start check the session in code;
- `youtube-upload` checks its own secret;
- `youtube-connect`'s callback is proven by a single-use state value.

**Check:** **Edge Functions** lists the three, each with a recent deploy time.

## 3. Edge Function secrets (Supabase dashboard → Edge Functions → Secrets)

Secrets are project-wide: every function sees them, and only Edge Functions read them.

| Name | Value | Secret? | Used by |
|---|---|---|---|
| `R2_ACCOUNT_ID` | `e24d46b66a05c07a11810bb5b58274a8` | no | r2-upload, youtube-upload |
| `R2_BUCKET` | `aqs-staging-video-uploads` | no | r2-upload, youtube-upload |
| `R2_ACCESS_KEY_ID` | the Access Key ID of the R2 API token (Object Read & Write, this bucket only) | **yes** | r2-upload, youtube-upload |
| `R2_SECRET_ACCESS_KEY` | that token's Secret Access Key | **yes** | r2-upload, youtube-upload |
| `YOUTUBE_CLIENT_ID` | the Google OAuth client ID (§5) | no | youtube-connect, youtube-upload |
| `YOUTUBE_CLIENT_SECRET` | the Google OAuth client secret (§5) | **yes** | youtube-connect, youtube-upload |
| `YOUTUBE_CHANNEL_ID` | the AQS channel's id, `UC` + 22 characters (YouTube Studio → Settings → Channel → Advanced) | no | youtube-connect, youtube-upload |
| `YOUTUBE_UPLOAD_SECRET` | the Vault value from §8 (64 hex characters) | **yes** | youtube-upload |
| `SITE_URL` | `https://aqs-learning-staging.onrender.com` (already set) | no | youtube-connect |
| `ALLOWED_ORIGINS` | already set; must include the staging site | no | all |

**R2 keys:**
- Type them exactly as Cloudflare showed them, with no spaces and no quotes.
- The functions refuse a malformed account ID or bucket name and answer "This service is not configured" without saying which value is wrong.
- If the R2 keys were ever added to Render, delete them there: the site is static and must never hold them.

## 4. R2 bucket: CORS and lifecycle (Cloudflare dashboard → R2 → `aqs-staging-video-uploads` → Settings)

**CORS policy.** Browsers send the parts straight to R2, and the upload needs the `ETag` header back:
```json
[
  {
    "AllowedOrigins": ["https://aqs-learning-staging.onrender.com"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["content-type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

**Object lifecycle rules:**
- Keep or add a rule that aborts incomplete multipart uploads. One day is enough.
- Add no expiry rule for whole objects: the database decides when a file is deleted.

**Public access:** stays disabled, with no r2.dev subdomain and no custom domain.

**Check without the dashboard:** the storage check (§6, checks 9 and 10) sends the browser's CORS question to the bucket from the deployed function, so the rule can be confirmed by whoever runs the check.

## 5. Google Cloud: OAuth client (free)

These steps are done by someone signed in to Google Cloud with the AQS account.
1. Create a Google Cloud project, for example `aqs-staging-youtube`, and enable **YouTube Data API v3**.
2. **OAuth consent screen.**
   - User type: **Internal** if the AQS channel belongs to a Google Workspace account of the same organisation. Otherwise **External**.
   - Scopes: `.../auth/youtube.upload` and `.../auth/youtube.readonly`.
3. **Credentials → Create OAuth client ID** (Web application).
   - Authorised redirect URI, exactly: `https://txpaszokduxewyojrnmq.supabase.co/functions/v1/youtube-connect`.
   - Enter the client ID and secret as Edge Function secrets (§3).

**Two Google restrictions outside this code (record their status in the handoff):**
- **External app in "Testing" status.** Google expires refresh tokens after 7 days. The worker then marks the connection broken, and a Platform Admin has to reconnect.
  Fix: an Internal app, or publish the app ("In production"), which may need Google's verification.
- **No audit needed for Unlisted uploads.** Google's quota and compliance page (checked 13 Dec 2026) says uploads from unverified API projects are not restricted to Private, and no audit is needed for public or unlisted uploads within the default quota.
  If YouTube nevertheless reports a new upload as Private, the worker fails the job with "private, not unlisted" and keeps the R2 file, as designed.

## 6. Connectivity check (no credentials leave Supabase)

1. Sign in to the staging site as a Platform Admin ("ZZ" test account).
2. Go to **Video reviews → YouTube channel and storage** (`/admin/youtube`).
3. Select **Run the storage check**. The deployed `r2-upload` function runs ten checks with the Edge Function secrets, and the page shows pass or fail with HTTP codes only.

| # | Check | Expected |
|---|---|---|
| 1 | upload a 1 KiB test object | HTTP 200 |
| 2 | read it back; contents identical (SHA-256) | HTTP 200 |
| 3 | delete it | HTTP 204 |
| 4 | it is gone after the delete | HTTP 404 |
| 5 | an unsigned (anonymous) request is refused | 400 or 403 (not 200, not 404) |
| 6 | the key cannot list the account's buckets | 401 or 403 |
| 7 | the key is refused on another bucket | 401 or 403 |
| 8 | the key can list its own bucket | HTTP 200 |
| 9 | CORS: a browser on `SITE_URL` may upload a part (preflight for PUT with `content-type`) | allowed |
| 10 | CORS: a browser on another site may not | not allowed |

**What the results mean:**
- Each test object goes under an all-zero course ID, so it can never be mistaken for a real video, and it is deleted in check 3.
- **Fail on 1–4:** a wrong key or account ID, or a token that is not Read & Write.
- **Fail on 6–7:** the token is wider than this bucket. Replace it with a bucket-scoped token.
- **Fail on 5:** public access is on.
- **Fail on 9:** the bucket has no CORS rule for the staging site, or it misses `PUT` or `content-type` (§4).
- **Fail on 10:** the CORS rule allows every site (`*`). Limit it to the staging site.

Function logs show only `r2 selftest passed` or `failed`, followed by a string of ten 1s and 0s.

## 7. Connect the AQS channel

1. On `/admin/youtube`, select **Connect the AQS channel**.
2. Sign in to Google **with the account that owns the AQS channel** and allow both permissions.
3. You return to `/admin/youtube?youtube=<outcome>`:

| Outcome | What happened |
|---|---|
| `connected` | Stored. The page shows the channel name and ID. |
| `wrong-channel` | Another channel. Nothing was stored, and Google's permission was given back. |
| `cancelled` / `expired` | Start again. |
| `failed` | Usually no lasting permission. Remove AQS from the Google account's connected apps and connect again. |

**Check:**
```sql
select status, channel_id, channel_title, connected_at from private.youtube_connection;
```
The query should show `connected` and the AQS channel ID. No token is visible.

## 8. Worker secret and schedule (SQL editor, as postgres)

```sql
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'aqs_youtube_upload_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'aqs_youtube_upload_secret',
                                'x-youtube-secret for youtube-upload (0032 runbook)');
  end if;
end $$;
```
- Copy the value into `YOUTUBE_UPLOAD_SECRET` only (§3). Read it with `select decrypted_secret from vault.decrypted_secrets where name = 'aqs_youtube_upload_secret';` in the SQL editor.
- Never paste it anywhere else.

```sql
select cron.schedule('aqs-youtube-upload', '* * * * *', $job$
  select net.http_post(
    url     := 'https://txpaszokduxewyojrnmq.supabase.co/functions/v1/youtube-upload',
    headers := jsonb_build_object('Content-Type', 'application/json',
                 'x-youtube-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'aqs_youtube_upload_secret')),
    body    := '{"max_jobs": 3}'::jsonb,
    timeout_milliseconds := 150000);
$job$);
select jobname, schedule from cron.job where jobname = 'aqs-youtube-upload';
```

**How a run behaves:**
- **Idle runs** (no approved R2 video waiting) make no Google call.
- **Run limits:** one run works at most 100 seconds. Each job holds a database lease, so overlapping runs never upload the same file twice.
- **A video YouTube already has** is found by its marker (`aqs-submission:<id>/v<version>`) and adopted rather than uploaded again.
- **Daily YouTube limit** (default: 100 uploads a day per project, separate from the 10,000-unit quota): the run stops and retries the next day.

**Pause:**
```sql
select cron.unschedule('aqs-youtube-upload') where exists (select 1 from cron.job where jobname = 'aqs-youtube-upload');
```
Jobs stay queued, and the R2 files are kept.

## 9. Switch the staging site to R2 uploads

- In Render (`aqs-learning-staging` → Environment), set `VITE_VIDEO_STORE` = `r2` and redeploy.
- The static site's CSP already allows the R2 account host for uploads and previews (`render.yaml`).

**Undo:** remove the variable and redeploy. New submissions go to Supabase Storage again, and existing R2 submissions keep working.

## 10. End-to-end journey (ZZ data; record each result in the handoff)

1. As a ZZ instructor on a public ZZ course, submit a small MP4. Check:
   - the progress bar runs;
   - `video_submissions.storage_backend = 'r2'`;
   - `r2_uploaded_at` is set;
   - the status is `submitted`.
2. As another Platform Admin: open the preview (it comes from R2), start the review, and approve.
3. Within a few minutes, the status on the lesson editor and the review page moves through:
   - `upload_queued`;
   - `upload_uploading` (%);
   - `upload_processing`;
   - `upload_ready`.
4. In YouTube Studio (AQS channel), the video exists as **Unlisted**.
5. In the database:
   - `r2_deleted_at` is set;
   - the object is gone from the bucket (Cloudflare dashboard);
   - the job's `r2_deleted_at` is set.
6. Gate 2:
   - **Use this video below**, then run the technical check;
   - confirm each item;
   - **Attach to the lesson**;
   - the learner page plays it.
7. **Failure path:** while the channel is disconnected, approve another ZZ submission. The job waits, and the R2 file stays. Reconnect, and it completes.

## Undo (staging, exact names)

```sql
select cron.unschedule('aqs-youtube-upload') where exists (select 1 from cron.job where jobname = 'aqs-youtube-upload');
select public.youtube_disconnect();  -- as a Platform Admin session, or update private.youtube_connection as postgres
delete from vault.secrets where name = 'aqs_youtube_upload_secret';
```

**Then:**
- **Edge Function secrets:** delete the R2 and YouTube values.
- **Cloudflare:** revoke the R2 API token.
- **Google:** remove AQS from the channel account's connected apps.
- **Schema:** to remove the schema itself, run the rollback (§1) after reading its header.
