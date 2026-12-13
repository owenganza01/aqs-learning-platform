# Runbook: email and certificate scheduling with a daily limit (migration 0033)

Prepared 8 December 2026 for staging (`aqs-staging`). **Nothing here has been run on any hosted project.**
Each step needs Owen's approval. It replaces step 7 of `email-delivery.md` and step 5 of `certificates.md`.
The audit of 7 December 2026 proposed a schedule that was not approved:
- it ran every minute, 10 emails a run, with no daily limit;
- its undo deleted every Vault secret starting with `aqs_`.

## Why there is a limit

Application email and the Supabase Auth emails (sign-up confirmation, password reset) both send from one
Gmail account. Gmail allows about **500 recipients in any rolling 24 hours** for an ordinary account.

The limit lives in the database (0033), so no scheduler setting, retry or second worker can go past it:

| Setting (`private.email_settings`) | Default | Meaning |
|---|---|---|
| `daily_recipient_limit` | 150 | Most application emails claimed in any rolling 24 hours (each has one recipient) |
| `certificate_daily_limit` | 50 | Part of the 150 that certificate emails may use, so they cannot crowd out invitations |

Plan for the shared account (revised after review on 8 December 2026):
- **Auth emails:** set Supabase's "Rate limit for sending emails" to **5 per hour** (step 1).
  - Supabase counts this per hour, project-wide, across sign-up, password reset and email-change requests ("Sum of combined requests project-wide", Supabase Auth rate-limit documentation), so 5 an hour is at most 120 a day.
  - It is 30 per hour today, which allows up to 720 a day.
- **Application emails:** at most 150 a day (0033's default).
- **Together:** at most about 270 a day. That leaves about 230 for the owner's own use of the same Gmail account and for Gmail's limit being approximate. The first proposal (10 an hour + 250, up to 490) left almost no room.
- **Staging needs far less than this.** If Auth refuses a request (429 `over_email_send_rate_limit`), the person simply asks again later.

What happens when the limit is reached:
- The rest stays `queued`. No attempt is used and nothing is failed.
- As the 24-hour window moves, the queue is sent oldest first: request, decision and invitation emails before certificate emails.
- An email that fails 8 times (backoff up to 6 hours) becomes `failed`. It stays in `private.email_outbox` with its history in `private.email_events`, so nothing loops for ever and nothing disappears.

Tested in the sandbox (8 Dec 2026):
- pgTAP `101_email_daily_limit` (45 tests, including outbox clean-up that cannot erase recent history);
- `scripts/db-sandbox/email-quota-concurrency-check.sh`: 20 simultaneous claimers never exceed the limit, and clean-up attempted during claims deletes nothing. Without the lock they claimed 30 against a limit of 12;
- the rollback check for 0033.

## Steps

### 0. Before you start
- A fresh, restore-tested backup of staging (as for every migration).
- Apply migration 0033 with the guarded wrapper, after its pull request is merged. Approval gate.

### 1. Lower the Auth email rate (dashboard)
Supabase → Authentication → **Rate Limits** → "Rate limit for sending emails": **5** per hour → Save.
- **Check:** the field shows 5.
- **Undo:** set it back to 30.

### 2. Turn on pg_cron (dashboard)
Supabase → Database → **Extensions** → `pg_cron` → Enable.
- **Check:** `select extversion from pg_extension where extname = 'pg_cron';` returns a version.
- **Undo:** only after step 4's undo, and only if `select count(*) from cron.job;` returns 0 (no other job
  uses it): disable `pg_cron` on the same page.

### 3. Create the two secrets in Vault (SQL editor, as postgres)
The values are generated inside the database: nobody types them, and they never appear in chat. Safe to run
twice: an existing secret is left alone.
```sql
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'aqs_email_send_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'aqs_email_send_secret',
                                'x-email-secret for email-send (0033 runbook)');
  end if;
  if not exists (select 1 from vault.secrets where name = 'aqs_cert_generate_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'aqs_cert_generate_secret',
                                'x-certificate-secret for certificate-generate (0033 runbook)');
  end if;
end $$;
select name from vault.secrets where name in ('aqs_email_send_secret', 'aqs_cert_generate_secret') order by name;
```
- **Check:** the last query lists both names.
- Then copy each value **into the matching Edge Function secret field only** (`EMAIL_SEND_SECRET`,
  `CERT_GENERATE_SECRET`). Run `select name, decrypted_secret from vault.decrypted_secrets where name in
  ('aqs_email_send_secret', 'aqs_cert_generate_secret');` in the SQL editor and paste from there. Never paste them into a chat.

### 4. Schedule the two jobs (SQL editor, as postgres)
`cron.schedule` with an existing job name replaces that job, so running this twice still leaves one job each.
The function addresses are not secrets, so they are written here and not stored in Vault.
```sql
select cron.schedule('aqs-email-send', '*/5 * * * *', $job$
  select net.http_post(
    url     := 'https://txpaszokduxewyojrnmq.supabase.co/functions/v1/email-send',
    headers := jsonb_build_object('Content-Type', 'application/json',
                 'x-email-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'aqs_email_send_secret')),
    body    := '{"limit": 10}'::jsonb,
    timeout_milliseconds := 60000);
$job$);

select cron.schedule('aqs-certificate-generate', '*/15 * * * *', $job$
  select net.http_post(
    url     := 'https://txpaszokduxewyojrnmq.supabase.co/functions/v1/certificate-generate',
    headers := jsonb_build_object('Content-Type', 'application/json',
                 'x-certificate-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'aqs_cert_generate_secret')),
    body    := '{"limit": 5}'::jsonb,
    timeout_milliseconds := 60000);
$job$);

select jobname, schedule from cron.job where jobname in ('aqs-email-send', 'aqs-certificate-generate') order by jobname;
```
What this allows:
- **email-send:** every 5 minutes, at most 10 a run, so at most 120 an hour. The database still stops it at 150 a day.
- **certificate-generate:** every 15 minutes, at most 5 certificates a run (PDFs). Their emails go through the same queue and stay within the 50 a day.

- **Check:** after 5 minutes, look at the responses:
  ```sql
  select status_code, left(content::text, 200) from net._http_response order by created desc limit 4;
  ```
  - Before the Edge secrets are set, the answer is 503 "not configured": nothing is claimed and nothing is lost.
  - After they are set, the answer is 200 with `"claimed": n`.
- **Quota status at any time:** `select * from private.email_quota_status();` shows:
  - used and left in the last 24 hours, in total and for certificates;
  - how many emails are queued, due, sending and failed;
  - the oldest queued email.

### 5. Pause and restart
- **Pause:**
  ```sql
  select cron.unschedule('aqs-email-send')
   where exists (select 1 from cron.job where jobname = 'aqs-email-send');
  ```
  Emails stay queued.
- **Restart:** run the first `cron.schedule` of step 4 again. The backlog is sent oldest first, within the limit.

### Undo (exact names only)
```sql
select cron.unschedule(jobname) from cron.job where jobname in ('aqs-email-send', 'aqs-certificate-generate');
delete from vault.secrets where name in ('aqs_email_send_secret', 'aqs_cert_generate_secret');
```
- **Check:**
  ```sql
  select count(*) from cron.job where jobname in ('aqs-email-send', 'aqs-certificate-generate');
  ```
  gives 0, and the same count on `vault.secrets` for the two names gives 0. No other job or secret is touched.
- Then remove the Edge secrets `EMAIL_SEND_SECRET` and `CERT_GENERATE_SECRET` in the dashboard, if wanted.

### Names used (exact; nothing else is created or removed)
| Kind | Names |
|---|---|
| pg_cron jobs | `aqs-email-send`, `aqs-certificate-generate` |
| Vault secrets | `aqs_email_send_secret`, `aqs_cert_generate_secret` |
| Edge Function secrets (dashboard) | `EMAIL_SEND_SECRET`, `CERT_GENERATE_SECRET` (plus the email settings in `email-delivery.md`) |

Neither the setup nor the undo uses a pattern (`like`, wildcards), so no other job or secret can be touched.

### Changing the limits later (SQL editor)
```sql
update private.email_settings set daily_recipient_limit = 150, certificate_daily_limit = 50;
```
- The certificate limit can never be above the daily limit.
- Each change is recorded in `private.organization_audit` (`email.settings_change`), with the numbers and without any address.
