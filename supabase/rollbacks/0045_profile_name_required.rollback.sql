-- Rollback of 0045: restores 0002's private.profiles_guard (a changed name is no longer trimmed or required). No data change.
begin;

create or replace function private.profiles_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'AQS: profiles are never deleted (decision F8); deactivate and anonymize instead';
  end if;
  if new.id is distinct from old.id or new.created_at is distinct from old.created_at then
    raise exception 'AQS: profile id and created_at cannot be changed';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

commit;
