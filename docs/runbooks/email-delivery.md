# Runbook: transactional email delivery (migration 0024, email-send, email-webhook)

Prepared 23 November 2026 (WS-EMAIL). **Nothing here has been done on any hosted project.** Each step is an
owner operation that needs its own explicit authorisation (CLAUDE.md hard rules). Do staging first
(`aqs-staging`), with synthetic "ZZ Test" data only; repeat on production only after go-live approval.

## How it works (one paragraph)
Database functions (organisation requests, approval, certificates) call `private.enqueue_email(...)`, which
writes one row to `private.email_outbox` (idempotent on a dedupe key). Every minute pg_cron calls the Edge
Function `email-send` through pg_net with a shared secret. It claims a batch, renders each email with the AQS
template, sends it through Resend and records `accepted` (with Resend's message id) or a failure (permanent,
or retried with exponential backoff: 1, 2, 4 ... minutes, at most 8 attempts). Resend calls the Edge Function
`email-webhook` for `delivered`, `bounced`, `complained` and `delivery_delayed`; it verifies the signature
and records the event. A webhook that arrives before `email-send` has recorded Resend's message id (Resend can
report "delivered" within milliseconds) is **held** in `private.email_held_events`, never dropped, and applied as
soon as the id is recorded (`email_mark_accepted`) or by the sweep at the start of every `email-send` run
(`email_reconcile_held_events`; held events never matched within 7 days are marked `expired` and kept).
Staff and learner invitations from the Org Admin "Invitations" page go through the same outbox (the
`invitations` function calls `queue_invitation_email` as the inviter), and the page shows each email's progress.
Invitation emails never store a token: `email-send` mints a fresh token at send time
and stores only its hash, so each send (or resend) rotates the link and earlier links stop working.

Provider limits (daily/monthly sends, rate per second, number of domains) depend on the Resend plan:
**check Resend's current plan page** before go-live. A rate or quota refusal (HTTP 429) is retried
automatically; nothing is lost, but email is delayed.

## Gmail as the temporary sender (owner decision, 7 December 2026)

AQS has no domain yet, so development and staging send **from the owner's personal Gmail account**. Resend and
the old `hindaruton.com` domain are not used. Two separate pathways must both be set up; configuring one does
not configure the other.

| Pathway | Emails | Where it is configured |
|---|---|---|
| A. Supabase Auth | sign-up confirmation, password reset, email change, re-authentication | Supabase dashboard -> Authentication -> Emails -> SMTP Settings |
| B. AQS application | workspace request emails, approval/activation, Org Admin and staff/learner invitations, certificates | `email-send` Edge Function with `EMAIL_PROVIDER=gmail_smtp` |

**Why SMTP with an App Password, not the Gmail API:** both pathways can use it; it needs no Google Cloud project;
an App Password does not expire on a timer. (A Gmail API refresh token for an app left in "Testing" expires after
7 days.) Supabase Edge Functions block outgoing ports 25 and 587, so pathway B uses **port 465** (TLS from the
start); pathway A can use 465 too.

**Limits:** about 500 recipients per day for a personal Gmail account; no delivery webhooks (an email ends as
"accepted" = sent; bounces arrive in the Gmail inbox); the App Password is revoked when the Google password
changes; recipients see the Gmail address as the sender. Fine for staging, not for production.

### Owner steps (secrets are typed only into Google and Supabase fields, never into a chat or a file)
1. Google account: turn on 2-Step Verification; create an App Password (Google Account -> Security -> App passwords).
2. Pathway A, Supabase dashboard -> Authentication -> Emails -> SMTP Settings -> Enable custom SMTP:
   host `smtp.gmail.com`, port `465`, username = the Gmail address, password = the App Password,
   sender email = the same Gmail address, sender name `AQS E-Learning`. Save.
3. Pathway B, Supabase dashboard -> Edge Functions -> Secrets, add:
   `EMAIL_PROVIDER` = `gmail_smtp`; `GMAIL_SMTP_USER` = the Gmail address; `GMAIL_SMTP_APP_PASSWORD` = the App Password;
   `EMAIL_FROM` = `AQS E-Learning <the same Gmail address>`; `EMAIL_REPLY_TO` (optional); `SITE_URL` (if not set).
   `email-send` refuses to send (503, names only) when the From address is not the Gmail address.
4. Claude then schedules `email-send` (step 7 above), sets the operations inbox (step 8) and runs the delivery
   tests: one message per pathway to a real test inbox, checked as received.

Steps 6 (Resend webhook) and the `email-webhook` function are not used with Gmail.

## Secrets and settings (names only)
| Name | Where | What |
|---|---|---|
| `RESEND_API_KEY` | Edge Function secret | Resend API key, sending access only, restricted to the AQS domain |
| `EMAIL_FROM` | Edge Function secret | e.g. `AQS E-Learning <no-reply@mail.your-domain>` (must be on the verified domain) |
| `EMAIL_REPLY_TO` | Edge Function secret (optional, recommended) | a monitored AQS mailbox; "more information" and "declined" emails ask people to reply |
| `EMAIL_SEND_SECRET` | Edge Function secret **and** Vault | random, at least 32 characters (`openssl rand -hex 32`) |
| `RESEND_WEBHOOK_SECRET` | Edge Function secret | `whsec_...` signing secret shown by Resend for the webhook endpoint |
| `SITE_URL` | Edge Function secret (already set for `invitations`) | the app's public URL; links are built from it |
| `private.email_settings.operations_inbox` | database row | AQS inbox that receives "new workspace request" emails |

Never paste a secret into a shared terminal, a ticket or this repository. Use `--env-file` with a file that
is deleted afterwards.

## Steps (in order)

### 1. Verify the sending domain in Resend
In Resend: Domains -> Add domain. Use a subdomain you control (for example `mail.<aqs-domain>`). Add the DNS
records Resend shows at your DNS host: the **SPF** records (TXT, and the MX record for the bounce subdomain)
and the **DKIM** TXT record. Adding a DMARC TXT record (`_dmarc`, start with `p=none`) is recommended.
- **Check:** the domain shows **Verified** in Resend (DNS can take up to a few hours).
- **Undo:** delete the domain in Resend and remove the DNS records.

### 2. Create the API key
Resend: API Keys -> Create. Permission **Sending access**, domain = the verified domain. Copy it once.
- **Check:** the key is listed with sending access for that domain only.
- **Undo:** revoke the key in Resend.

### 3. Set the Edge Function secrets
Write a temporary file (outside the repository) with `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`,
`EMAIL_SEND_SECRET` (and `SITE_URL` if not already set), then:
```
supabase secrets set --project-ref <staging-ref> --env-file /path/outside/repo/email.env
rm /path/outside/repo/email.env
```
Keep the `EMAIL_SEND_SECRET` value for step 7 (Vault). `RESEND_WEBHOOK_SECRET` is set in step 6.
- **Check:** `supabase secrets list --project-ref <staging-ref>` lists the names (values are not shown).
- **Undo:** `supabase secrets unset --project-ref <staging-ref> RESEND_API_KEY EMAIL_FROM EMAIL_REPLY_TO EMAIL_SEND_SECRET`.

### 4. Apply migration 0024
File: `supabase/migrations/20261123120000_0024_email_outbox.sql` (after 0023; before 0025/0026, which call it).
Apply it the same way as earlier migrations (staging runbook), in one transaction.
- **Check (SQL editor, as postgres):**
  ```sql
  select count(*) from private.email_settings;                      -- 1
  select to_regprocedure('private.enqueue_email(text,text,jsonb,text,uuid)') is not null;  -- true
  select has_function_privilege('authenticated', 'public.email_claim_batch(integer)', 'execute');  -- false
  ```
- **Undo:** `supabase/rollbacks/0024_email_outbox.rollback.sql` (roll back 0025/0026 first if applied; unschedule step 7 first).

### 5. Deploy the two Edge Functions
```
supabase functions deploy email-send    --project-ref <staging-ref>
supabase functions deploy email-webhook --project-ref <staging-ref>
```
(`supabase/config.toml` sets `verify_jwt = false` for both: `email-send` checks its own secret, `email-webhook` checks Resend's signature.)
- **Check:** `curl -s -X POST https://<staging-ref>.supabase.co/functions/v1/email-send -H 'Content-Type: application/json' -d '{}'`
  answers **401** (no secret). With the header `x-email-secret: <EMAIL_SEND_SECRET>` it answers 200 and
  `{"claimed":0,...}` on an empty queue, or **503 naming the missing settings** if a secret is missing.
- **Undo:** `supabase functions delete email-send --project-ref <staging-ref>` (same for `email-webhook`).

### 6. Register the webhook in Resend
Resend: Webhooks -> Add endpoint. URL `https://<staging-ref>.supabase.co/functions/v1/email-webhook`; events
`email.delivered`, `email.bounced`, `email.complained`, `email.delivery_delayed`. Copy the signing secret
(`whsec_...`) and set it:
```
supabase secrets set --project-ref <staging-ref> --env-file /path/outside/repo/webhook.env   # RESEND_WEBHOOK_SECRET=whsec_...
```
- **Check:** after step 9's smoke test, Resend's webhook log shows **200** responses; a request without a valid
  signature answers 401.
- **Undo:** delete the endpoint in Resend; `supabase secrets unset --project-ref <staging-ref> RESEND_WEBHOOK_SECRET`.

### 7. Schedule email-send every minute (pg_cron + pg_net, secret in Vault)
Enable the `pg_cron` and `pg_net` extensions (Database -> Extensions) if they are not enabled. Then, as postgres:
```sql
select vault.create_secret('https://<staging-ref>.supabase.co/functions/v1/email-send', 'aqs_email_send_url');
select vault.create_secret('<EMAIL_SEND_SECRET value>', 'aqs_email_send_secret');
select cron.schedule('aqs-email-send', '* * * * *', $job$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'aqs_email_send_url'),
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-email-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'aqs_email_send_secret')),
    body    := '{"limit": 20}'::jsonb,
    timeout_milliseconds := 30000);
$job$);
```
- **Check:** `select status, start_time from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'aqs-email-send') order by start_time desc limit 5;`
  shows `succeeded`, and `select status_code, left(content::text, 200) from net._http_response order by created desc limit 5;` shows 200.
- **Undo:** `select cron.unschedule('aqs-email-send');` then
  `delete from vault.secrets where name in ('aqs_email_send_url', 'aqs_email_send_secret');`

### 8. Set the AQS operations inbox
```sql
update private.email_settings set operations_inbox = '<ops mailbox on the AQS domain>';
```
Until it is set, "new workspace request" emails wait in the queue (they are not lost).
- **Check:** `select operations_inbox is not null from private.email_settings;` -> true. The change is audited
  (`private.organization_audit`, action `email.settings_change`, without the address).
- **Undo:** `update private.email_settings set operations_inbox = null;`

### 9. Smoke test (staging, synthetic data, Resend's test addresses)
```sql
select private.enqueue_email('org_workspace_activated', 'delivered@resend.dev', '{"organization_name": "ZZ Test Org"}', 'smoke:delivered:1');
select private.enqueue_email('org_workspace_activated', 'bounced@resend.dev',   '{"organization_name": "ZZ Test Org"}', 'smoke:bounced:1');
-- wait 1-2 minutes
select dedupe_key, status, attempts, last_error from private.email_outbox where dedupe_key like 'smoke:%';
```
- **Check:** `delivered` and `bounced` respectively; `private.email_events` shows `queued, claimed, accepted, delivered|bounced`.
- **Undo:** none needed (rows are history; retention is decided with R4/L6).

## Day-to-day checks
```sql
select status, count(*) from private.email_outbox group by status;                       -- queue health
select id, kind, attempts, last_error, updated_at from private.email_outbox
 where status = 'failed' order by updated_at desc limit 20;                               -- failures (no addresses shown)
select count(*) from private.email_outbox where status = 'queued' and next_attempt_at < now() - interval '10 minutes';  -- stuck queue: scheduler down?
select state, count(*) from private.email_held_events group by state;                     -- webhooks waiting for their message id
```
Held events normally move to `applied` within a minute. Events still `held` after several minutes usually mean
`email-send` stopped after Resend accepted (the stale-claim reclaim then records it); `expired` ones (7 days)
belong to messages this outbox never recorded and need no action.
To retry a failed email after fixing the cause: `update private.email_outbox set status = 'queued', attempts = 0, next_attempt_at = now(), last_error = null where id = '<id>' and status = 'failed';`
(an invitation email gets a new link token when it is sent again).

## Notes
- The `invitations` Edge Function queues staff/learner invitation emails in the outbox (review finding 5,
  23 November 2026) when `RESEND_API_KEY` and `EMAIL_FROM` are set; it no longer calls Resend itself. When they
  are not set, or queuing fails (for example 0024 is not applied yet), it returns the link once for the inviter to
  pass on, as before. Redeploy `invitations` with the other functions of update 4; before 0024 it falls back safely.
- A queued invitation returns no link to the inviter: `email-send` replaces the token when it sends, so a link
  shown earlier would stop working.
- Outbox rows hold recipient addresses and display names. Retention is not decided (R4/L6); decide before real personal data.
- If the stale-claim safety net re-sends an email after a crash, Resend's idempotency key (`aqs-email/<id>`,
  kept 24 hours) prevents a duplicate for fixed-content emails; invitation emails rotate the token instead.

## Changes of 25 November 2026 (not yet on any hosted project)
- **Certificate emails carry the PDF (A11).** `record_certificate_result` stores a reference
  `{bucket: "certificates", path: "<org id>/<certificate id>.pdf", filename: "AQS-certificate-<code>.pdf"}` in the
  outbox row (never the file). `email-send` reads that one file with the service key and attaches it (Resend
  `attachments`, base64). Both the database (`email_check_data`) and `email-send` refuse any other bucket, any other
  path shape, another organisation's file, a non-PDF or a file over 5 MB. If the file cannot be read yet, the email
  waits and is retried; it is never sent without the attachment. Deploy order: 0024 and 0026 (both changed), then
  `email-send`.
- **Decline emails carry the reason written for the applicant (A4).** The Platform Admin writes it in a separate,
  required field; the internal note is never emailed.
- **Request-received emails repeat no typed text (security review M1).** The subject and body carry only the
  AQS reference, so the public form cannot be used to send AQS-branded email with someone else's words.
- **Subjects are one clean line (I8).** Control characters and line breaks are removed.

### Exact Resend set-up checklist (owner; nothing here was done by Claude)
1. Resend account owned by AQS (free tier is enough for staging; a paid plan is a purchase decision).
2. Domains → Add domain → a sending subdomain you control, e.g. `mail.<aqs-domain>`; region nearest your users.
3. At your DNS host, add **exactly the records Resend shows** for that domain (Resend generates the values; do not
   copy them from anywhere else). Checked against Resend's documentation on 25 November 2026:
   - older domains: an **MX** and a **TXT** record (`v=spf1 include:amazonses.com ~all`) at `send.<sending subdomain>`
     for SPF, and a **TXT** record at `resend._domainkey.<sending subdomain>` for DKIM;
   - **domains created after August 2026 may be shown CNAME records instead.** A CNAME cannot share its name with
     any other record, so the `send` name must be free;
   - recommended: DMARC, a TXT record at `_dmarc.<aqs-domain>` with `v=DMARC1; p=none;` to start.
   - If your DNS host is Cloudflare, set these records to **DNS only** (not proxied).
   Check: the domain shows **Verified** in Resend (often within 15 minutes, sometimes a few hours).
4. API Keys → Create → **Sending access**, restricted to that domain → store it only in the secret step below.
5. Webhooks → Add endpoint → URL `https://<staging-ref>.supabase.co/functions/v1/email-webhook`, events
   `email.delivered`, `email.bounced`, `email.complained`, `email.delivery_delayed` → copy the signing secret.
6. Supabase → Edge Functions → Secrets (or `supabase secrets set --env-file …` from a file outside the repository):
   `RESEND_API_KEY`, `EMAIL_FROM` (an address on the verified subdomain), `EMAIL_REPLY_TO` (monitored inbox),
   `RESEND_WEBHOOK_SECRET`, `EMAIL_SEND_SECRET` (≥ 32 random characters; also stored in Vault for the schedule),
   `CERT_GENERATE_SECRET` (≥ 32; Vault too), `SITE_URL`.
7. Never paste any of these into chat, a ticket or the repository.

Resend's DNS record names and values can change; the values Resend shows on its Domains page are the authority.
