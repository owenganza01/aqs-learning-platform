# YouTube channel permission: ending the 7-day expiry (15 December 2026)

## The problem (staging evidence)

The AQS YouTube connection uses a Google OAuth app in **Testing** status (External user type). Google expires refresh tokens issued by Testing apps after **7 days**. The staging channel was connected 15 Dec 01:19 UTC, so uploads would have stopped around 22 Dec. A Platform Admin would then have to reconnect every week. In production, that would silently stall every video approval.

When the token is refused, the worker marks the connection broken (`youtube_connection_broken`) and stops. Jobs stay queued and R2 files are kept, so nothing is lost; the system just stops publishing.

## Options

| Option | Effect | Cost and effort | Assessment |
|---|---|---|---|
| A. Stay in Testing and reconnect weekly | Works | A person every 7 days, forever | Not sustainable; a missed week stalls publishing |
| **B. Publish the app ("In production") without verification** | Refresh tokens no longer expire after 7 days. Consent shows Google's "unverified app" warning; at most 100 users may ever grant it | Free; one click by the project owner, then one reconnect | **Recommended.** Only one account, the AQS channel owner, ever grants this permission, and only through `/admin/youtube`. The warning and the 100-user cap never matter |
| C. Publish and complete Google verification for the sensitive scope `youtube.upload` | No warning, no cap | Free, but needs a verified domain, a public homepage and privacy policy on it, a scope justification and a demo video; review can take weeks | Optional later, once the production domain and legal pages exist. Not needed for function |
| D. Internal user type | No expiry, no verification | Needs a Google Workspace organisation that owns the channel's account | Not available: the channel's account is a consumer Google account |
| E. Service account | — | YouTube uploads do not support service accounts | Not possible |

Sources: Google's OAuth production-readiness overview (the 7-day limit applies to Testing status); Google Cloud help "Unverified apps" and "Manage App Audience" (warning screen and the lifetime cap of 100 users for unverified sensitive scopes).

**Scopes requested** (`supabase/functions/youtube-connect/connect.ts`): `youtube.upload` and `youtube.readonly`. Both are sensitive, not restricted, so no security assessment (CASA) is ever required. The client asks for `access_type=offline` with `prompt=consent`, so every reconnect issues a fresh refresh token.

**Private-upload lock:** Google documents that uploads from unverified API projects may be locked as private until a YouTube API audit. The live staging test (15 Dec) shows our project's uploads arrive **Unlisted** (`isUnlisted: true` on both test videos), so the lock does not apply to this project today. The worker refuses anything that is not Unlisted (`worker.ts`, "the video is … not unlisted"), so a future lock would fail loudly and keep the R2 file; it would never publish wrongly. If that happens, apply for the audit (YouTube API Services audit form).

## Done on 16 December 2026 (staging evidence, Google Cloud project `aqs-learning-local`)

Owner instruction of 16 Dec: proceed with the Google Cloud work using Franco's Editor role.

- Branding: filled the three empty links needed to publish: home page `https://aqs-learning-staging.onrender.com/`, privacy `…/privacy`, terms `…/terms` (the owner's provisional legal texts). Added `aqs-learning-staging.onrender.com` to the authorised domains (`onrender.com` is a public suffix). **No logo**, because a logo would force verification.
- Audience: **Publish app → Confirm**. The status now reads **In production**. Undo: Audience → **Back to testing**.
- Data Access is unchanged. The YouTube scopes are requested at run time, not declared, so Google treats the app as unverified (the warning screen and the 100-user lifetime cap apply).
- The same project holds the staging Supabase Google sign-in client ("AQS staging (Supabase)"). Sign-in only asks for openid, email and profile, so it gets no unverified warning. Staging Google sign-in is now open to any Google account, as email sign-up already is.
- **Remaining:** the reconnect (step 2 below) must be done by a Google account that can act as the AQS channel: its owner, or a Manager of the channel's Brand Account. Permissions granted in YouTube Studio only are not enough for the API. Tokens issued from now on do not expire after 7 days.

## What the owner does (once, about 5 minutes)

Only the Google Cloud project owner can do steps 1–2, and only the channel owner can do step 3.

1. Google Cloud console → the project that holds the AQS YouTube OAuth client → **Google Auth Platform → Audience**.
2. Under "Publishing status", choose **Publish app**, then confirm. The status becomes "In production". Ignore the offer to start verification.
3. On staging, sign in as a Platform Admin. Open `/admin/youtube` and choose **Connect the AQS channel**. Sign in to Google with the account that owns the AQS channel. On "Google hasn't verified this app", choose **Advanced → Go to … (unsafe)**: it is AQS's own app. Allow both permissions.

A token from the Testing period keeps its 7-day limit, so the reconnect in step 3 is required. It also completes the staging disconnect test (below).

**Verify (Claude does this):**
- `/admin/youtube` shows "Connected" with the new time;
- the waiting staging job (ZZ clip C v3) uploads within a minute;
- the connection is still valid more than 7 days later.

**Production:** use the same OAuth app, already in production. Connect the production channel once from production `/admin/youtube`. Nothing else differs.

## Disconnect test on staging (15 Dec, staging evidence)

1. As a Platform Admin, **Disconnect** on `/admin/youtube`. It first failed (defect D-4, fixed by migration 0034, applied on staging). After 0034:
   - the status is "Not connected";
   - the Vault reference is cleared;
   - the audit entry `youtube.disconnect` is recorded;
   - the worker's connection view is empty.
2. ZZ clip C v3 was approved while disconnected. The worker reported "the AQS YouTube channel is not connected" and stayed idle. The job stayed `queued` (0 attempts, 0 bytes), and the R2 file was kept.
3. **Waiting for the owner's reconnect (step 3 above).** After it, the job must upload, reach `ready`, and delete its R2 copy.
