# Retention runbook (0038, OD-12)

Owner decisions, 21 December 2026:

| Record | Kept for | Then |
| --- | --- | --- |
| Documents uploaded with a workspace request | 90 days after the request is **declined** | File and record deleted. Approved organisations keep theirs. The request itself and its history stay. |
| Emails (outbox) and their delivery events | 90 days after they were queued, once finished | Deleted. Held provider events already expire after 7 days. |
| Request-form attempts, company-email sign-in attempts (hashed addresses or ids only) | 30 days | Deleted |
| Organisation and Platform Admin audit logs | 2 years | Deleted |
| Certificate of a deactivated account | Always | Still checks as genuine. The public check no longer shows the name. |

The periods are written in one place: `private.retention_cutoffs()` in migration 0038.

## How it runs

`pg_cron` calls the `retention-run` Edge Function once a day, with the header `x-retention-secret`.
- The secret lives only in Vault, as `aqs_retention_secret`. It is created with a random value that nobody reads.
- The database checks the header (`public.retention_caller_ok`). The function itself holds no secret.
- `{"mode": "dry-run"}` records the counts of what is due in `private.retention_runs` and deletes nothing.
- `{"mode": "delete"}` does three things, in this order:
  1. It removes the files of due request documents from the private bucket.
  2. It deletes their records. Only records whose files are gone are deleted.
  3. It deletes the other records that are due. The run and its counts go into `private.retention_runs`.

## Staging roll-out (in this order)

1. Take and verify a backup (`docs/runbooks/backup-restore.md`). Apply migration 0038, then check the post-apply queries below.
2. Deploy the Edge Functions `retention-run` and `certificate-verify`, both with `verify_jwt = false`.
3. Create the Vault secret. Its value is generated in the database and never printed:
   ```sql
   select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'aqs_retention_secret',
                              '0038 retention-run scheduler secret');
   ```
4. Schedule the daily job in **dry-run** mode. It runs at 02:17 UTC:
   ```sql
   select cron.schedule('aqs-retention-run', '17 2 * * *', $$
     select net.http_post(
       url     := 'https://txpaszokduxewyojrnmq.supabase.co/functions/v1/retention-run',
       headers := jsonb_build_object('Content-Type', 'application/json',
                    'x-retention-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'aqs_retention_secret')),
       body    := '{"mode": "dry-run"}'::jsonb,
       timeout_milliseconds := 60000);
   $$);
   ```
5. Show the owner the dry-run counts (`select * from private.retention_runs order by id desc limit 5`).
6. **Only after the owner's explicit approval** (deletion can't be undone), switch the job to delete mode:
   `select cron.alter_job((select jobid from cron.job where jobname = 'aqs-retention-run'), command := <the same command with {"mode": "delete"}>);`

Stop at any time with `select cron.unschedule('aqs-retention-run');`. To roll back, run `supabase/rollbacks/0038_retention.rollback.sql`. Rows that were already deleted are not restored.

## Post-apply checks

```sql
select count(*) = 4 from pg_proc where proname in ('retention_plan','retention_apply','retention_record_dry_run','retention_caller_ok');
select not has_function_privilege('authenticated', 'public.retention_apply(uuid[])', 'execute');
select tgname, tgfoid::regproc from pg_trigger where tgname in ('email_events_no_delete','organization_audit_no_delete','platform_admin_audit_no_delete');
select public.retention_plan();   -- as postgres: counts only, changes nothing
```
