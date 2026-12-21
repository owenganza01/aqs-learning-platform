-- =============================================================================
-- 0038 (OD-12, owner decisions of 21 December 2026): retention and deletion rules.
--
-- Until now every record below was kept indefinitely. The owner decided:
--   1. Documents uploaded with a workspace request are deleted 90 days after the request was DECLINED.
--      Approved organisations keep theirs. The request itself and its history stay.
--   2. Email records (outbox rows and their delivery events) are deleted 90 days after they were created,
--      once they are finished (delivered, bounced, failed, complained or accepted). Held provider events
--      already expire after 7 days (0024); applied or expired ones go with their email.
--   3. Short-lived security records are deleted after 30 days: request-form attempts (hashed addresses)
--      and company-email sign-in attempts. Admin audit logs (organisation and platform) are kept 2 years.
--   4. When a learner's account is deactivated (F8: accounts are never hard-deleted), the public check of
--      their certificate still confirms it is genuine, but no longer shows the person's name.
--
-- What it adds:
--   * private.retention_runs: one row per run (when, dry run or not, counts). Append-only.
--   * public.retention_plan(): what is due now (counts, and the storage paths of due request documents).
--     Changes nothing. service_role only (the retention-run Edge Function).
--   * public.retention_apply(p_document_ids uuid[]): deletes what is due. Request documents are deleted only
--     for the ids passed in, and only if they are still due: the Edge Function deletes the files through the
--     Storage API first and passes the ids whose files are gone. service_role only.
--   * private.forbid_change_except_retention(): the append-only audit and email-event tables refuse every
--     DELETE as before, except inside retention_apply (a transaction-local setting that only that function
--     sets). UPDATE and TRUNCATE stay refused. The request-document guard (0025) gets the same exception.
--   * public.verify_certificate (same signature): participant_name is null when the certificate holder's
--     profile is deactivated. Everything else is unchanged.
--
-- Nothing runs by itself: the daily schedule and the switch that allows deletion are set on the Edge
-- Function (RETENTION_DELETE_ENABLED), separately, after the owner has seen a dry run.
--
-- Rollback: supabase/rollbacks/0038_retention.rollback.sql (restores the triggers and 0026's
-- verify_certificate; drops the functions and the run log). Deleted rows are not restored.
-- =============================================================================

-- 1. Run log -------------------------------------------------------------------------------------------
create table private.retention_runs (
  id        bigint generated always as identity primary key,
  ran_at    timestamptz not null default now(),
  dry_run   boolean not null,
  counts    jsonb not null check (jsonb_typeof(counts) = 'object')
);
comment on table private.retention_runs is
  '0038 (OD-12): one row per retention run, with the number of records deleted (or due, for a dry run). Append-only.';
create trigger retention_runs_no_update   before update   on private.retention_runs for each row       execute function private.forbid_change();
create trigger retention_runs_no_delete   before delete   on private.retention_runs for each row       execute function private.forbid_change();
create trigger retention_runs_no_truncate before truncate on private.retention_runs for each statement execute function private.forbid_change();
revoke all on private.retention_runs from public, anon, authenticated, service_role;

-- 2. Append-only tables: DELETE allowed only inside retention_apply ----------------------------------
create function private.forbid_change_except_retention()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and current_setting('aqs.retention_run', true) = 'on' then
    return old;
  end if;
  raise exception 'AQS: % on %.% is not allowed', tg_op, tg_table_schema, tg_table_name;
end;
$$;
revoke execute on function private.forbid_change_except_retention() from public, anon, authenticated, service_role;

drop trigger email_events_no_delete on private.email_events;
create trigger email_events_no_delete before delete on private.email_events
  for each row execute function private.forbid_change_except_retention();
drop trigger organization_audit_no_delete on private.organization_audit;
create trigger organization_audit_no_delete before delete on private.organization_audit
  for each row execute function private.forbid_change_except_retention();
drop trigger platform_admin_audit_no_delete on private.platform_admin_audit;
create trigger platform_admin_audit_no_delete before delete on private.platform_admin_audit
  for each row execute function private.forbid_change_except_retention();

-- Request documents: 0025's guard refused every DELETE ("retention is not decided"). Now it is decided:
-- DELETE is allowed only inside retention_apply. UPDATE rules and the TRUNCATE refusal are unchanged.
create or replace function private.organization_request_documents_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and current_setting('aqs.retention_run', true) = 'on' then
    return old;
  end if;
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'AQS: a request document is deleted only by the retention rules (0038)';
  end if;
  if (new.id, new.request_id, new.file_name, new.content_type, new.size_bytes, new.sha256, new.object_path, new.created_at)
     is distinct from
     (old.id, old.request_id, old.file_name, old.content_type, old.size_bytes, old.sha256, old.object_path, old.created_at)
     or old.uploaded_at is not null then
    raise exception 'AQS: a request document only moves from registered to uploaded, once';
  end if;
  return new;
end;
$$;

-- 3. What is due ---------------------------------------------------------------------------------------
-- The periods live here, in one place, so the privacy text can quote them.
create function private.retention_cutoffs()
returns table (documents timestamptz, emails timestamptz, attempts timestamptz, audit timestamptz)
language sql
stable
set search_path = ''
as $$
  select now() - interval '90 days', now() - interval '90 days', now() - interval '30 days', now() - interval '2 years';
$$;
revoke execute on function private.retention_cutoffs() from public, anon, authenticated, service_role;

create function private.retention_due_emails()
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select o.id
    from private.email_outbox o
   where o.created_at < (select emails from private.retention_cutoffs())
     and o.status in ('accepted', 'delivered', 'bounced', 'failed', 'complained')
     and not exists (select 1 from private.email_held_events h where h.outbox_id = o.id and h.state = 'held');
$$;
revoke execute on function private.retention_due_emails() from public, anon, authenticated, service_role;

create function private.retention_counts()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'request_documents', (select count(*) from private.organization_request_documents d
                            join private.organization_requests r on r.id = d.request_id
                           where r.status = 'declined' and r.decided_at < (select documents from private.retention_cutoffs())),
    'emails',            (select count(*) from private.retention_due_emails()),
    'email_events',      (select count(*) from private.email_events e where e.outbox_id in (select private.retention_due_emails())),
    'request_attempts',  (select count(*) from private.organization_request_attempts a where a.attempted_at < (select attempts from private.retention_cutoffs())),
    'domain_attempts',   (select count(*) from private.domain_admission_attempts a where a.attempted_at < (select attempts from private.retention_cutoffs())),
    'organization_audit',(select count(*) from private.organization_audit a where a.occurred_at < (select audit from private.retention_cutoffs())),
    'platform_admin_audit',(select count(*) from private.platform_admin_audit a where a.occurred_at < (select audit from private.retention_cutoffs())));
$$;
revoke execute on function private.retention_counts() from public, anon, authenticated, service_role;

create function public.retention_plan()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return private.retention_counts() || jsonb_build_object(
    'documents', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'object_path', d.object_path) order by d.created_at)
        from private.organization_request_documents d
        join private.organization_requests r on r.id = d.request_id
       where r.status = 'declined' and r.decided_at < (select documents from private.retention_cutoffs())), '[]'::jsonb));
end;
$$;

-- 4. Deleting ------------------------------------------------------------------------------------------
create function public.retention_apply(p_document_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_counts jsonb;
  v_docs   integer;
  v_events integer;
  v_held   integer;
  v_emails integer;
  v_req    integer;
  v_dom    integer;
  v_oa     integer;
  v_pa     integer;
  v_ids    uuid[];
begin
  if p_document_ids is not null and cardinality(p_document_ids) > 1000 then
    raise exception 'AQS: at most 1000 documents per run' using errcode = '22023';
  end if;
  perform set_config('aqs.retention_run', 'on', true);

  delete from private.organization_request_documents d
   using private.organization_requests r
   where r.id = d.request_id
     and d.id = any (coalesce(p_document_ids, '{}'))
     and r.status = 'declined' and r.decided_at < (select documents from private.retention_cutoffs());
  get diagnostics v_docs = row_count;

  v_ids := array(select private.retention_due_emails());
  delete from private.email_events where outbox_id = any (v_ids);
  get diagnostics v_events = row_count;
  delete from private.email_held_events where outbox_id = any (v_ids) and state <> 'held';
  get diagnostics v_held = row_count;
  delete from private.email_outbox where id = any (v_ids);
  get diagnostics v_emails = row_count;

  delete from private.organization_request_attempts where attempted_at < (select attempts from private.retention_cutoffs());
  get diagnostics v_req = row_count;
  delete from private.domain_admission_attempts where attempted_at < (select attempts from private.retention_cutoffs());
  get diagnostics v_dom = row_count;
  delete from private.organization_audit where occurred_at < (select audit from private.retention_cutoffs());
  get diagnostics v_oa = row_count;
  delete from private.platform_admin_audit where occurred_at < (select audit from private.retention_cutoffs());
  get diagnostics v_pa = row_count;

  perform set_config('aqs.retention_run', 'off', true);
  v_counts := jsonb_build_object('request_documents', v_docs, 'emails', v_emails, 'email_events', v_events,
                                 'email_held_events', v_held, 'request_attempts', v_req, 'domain_attempts', v_dom,
                                 'organization_audit', v_oa, 'platform_admin_audit', v_pa);
  insert into private.retention_runs (dry_run, counts) values (false, v_counts);
  return v_counts;
end;
$$;

create function public.retention_record_dry_run()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_counts jsonb := private.retention_counts();
begin
  insert into private.retention_runs (dry_run, counts) values (true, v_counts);
  return v_counts;
end;
$$;

-- The scheduler's shared secret lives only in Vault (name aqs_retention_secret, created on the hosted project
-- with a random value that nobody types or reads). The retention-run function asks the database whether the
-- presented value matches, so the function needs no secret of its own. Without the Vault secret: false.
create function public.retention_caller_ok(p_presented text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select length(v.decrypted_secret) >= 32
       and extensions.digest(coalesce(p_presented, ''), 'sha256') = extensions.digest(v.decrypted_secret, 'sha256')
      from vault.decrypted_secrets v where v.name = 'aqs_retention_secret' limit 1), false);
$$;

revoke execute on function public.retention_plan(), public.retention_apply(uuid[]), public.retention_record_dry_run(),
  public.retention_caller_ok(text)
  from public, anon, authenticated, service_role;
grant execute on function public.retention_plan(), public.retention_apply(uuid[]), public.retention_record_dry_run(),
  public.retention_caller_ok(text)
  to service_role;
comment on function public.retention_caller_ok(text) is
  '0038 (OD-12): true when the presented value equals the Vault secret aqs_retention_secret (at least 32 characters). service_role only (retention-run).';

comment on function public.retention_plan() is
  '0038 (OD-12): what the retention rules would delete now (counts and due request-document paths). Changes nothing. service_role only (retention-run).';
comment on function public.retention_apply(uuid[]) is
  '0038 (OD-12): deletes what is due; request documents only for the ids given (files already removed). service_role only (retention-run).';
comment on function public.retention_record_dry_run() is
  '0038 (OD-12): records a dry run (counts only) in private.retention_runs. service_role only (retention-run).';

-- 5. Certificate check after an account is deactivated (owner decision 4) ----------------------------
create or replace function public.verify_certificate(p_code text)
returns table (
  valid             boolean,
  participant_name  text,
  course_title      text,
  organization_name text,
  completed_on      date
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_raw  text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_code text;
  v_c    public.certificates;
  v_name text;
begin
  if v_raw ~ '^[A-HJ-NP-Z2-9]{16}$' then
    v_code := substr(v_raw, 1, 4) || '-' || substr(v_raw, 5, 4) || '-' || substr(v_raw, 9, 4) || '-' || substr(v_raw, 13, 4);
    select * into v_c from public.certificates c where c.code = v_code and c.status in ('generated', 'emailed');
    if found then
      -- 0038 (OD-12): a deactivated account's certificate stays genuine, without the person's name.
      select case when p.status = 'deactivated' then null else v_c.participant_name end
        into v_name from public.profiles p where p.id = v_c.user_id;
      return query select true, v_name, v_c.course_title, v_c.organization_name,
                          (v_c.completed_at at time zone 'UTC')::date;
      return;
    end if;
  end if;
  return query select false, null::text, null::text, null::text, null::date;
end;
$$;
