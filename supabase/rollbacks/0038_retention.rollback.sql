-- Rollback of 0038 (retention, OD-12): restores the append-only triggers, 0025's request-document guard
-- and 0026's verify_certificate exactly; drops the retention functions and the run log.
-- DATA: rows already deleted by a retention run are NOT restored (they are gone). private.retention_runs
-- (counts only, no personal data) is dropped.
-- Runs as one transaction, like the other rollbacks.
begin;

drop function public.retention_caller_ok(text);
drop function public.retention_apply(uuid[]);
drop function public.retention_record_dry_run();
drop function public.retention_plan();
drop function private.retention_counts();
drop function private.retention_due_emails();
drop function private.retention_cutoffs();

drop trigger email_events_no_delete on private.email_events;
create trigger email_events_no_delete before delete on private.email_events
  for each row execute function private.forbid_change();
drop trigger organization_audit_no_delete on private.organization_audit;
create trigger organization_audit_no_delete before delete on private.organization_audit
  for each row execute function private.forbid_change();
drop trigger platform_admin_audit_no_delete on private.platform_admin_audit;
create trigger platform_admin_audit_no_delete before delete on private.platform_admin_audit
  for each row execute function private.forbid_change();
drop function private.forbid_change_except_retention();

create or replace function private.organization_request_documents_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'AQS: a request document is never deleted here (retention is not decided)';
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
begin
  if v_raw ~ '^[A-HJ-NP-Z2-9]{16}$' then
    v_code := substr(v_raw, 1, 4) || '-' || substr(v_raw, 5, 4) || '-' || substr(v_raw, 9, 4) || '-' || substr(v_raw, 13, 4);
    select * into v_c from public.certificates c where c.code = v_code and c.status in ('generated', 'emailed');
    if found then
      return query select true, v_c.participant_name, v_c.course_title, v_c.organization_name,
                          (v_c.completed_at at time zone 'UTC')::date;
      return;
    end if;
  end if;
  return query select false, null::text, null::text, null::text, null::date;
end;
$$;

drop table private.retention_runs;

commit;
