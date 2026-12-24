-- =============================================================================
-- 0043 (UAT-D02, staging acceptance audit of 24 December 2026): a display name cannot be changed to blank.
--
-- Why: the Profile page accepted an empty name and the database stored it (0002 checks only the length,
-- at most 200). Members lists then show a blank name and certificates fall back to the email's local part.
--
-- What changes: private.profiles_guard (0002), the BEFORE UPDATE/DELETE/TRUNCATE guard on public.profiles,
-- also trims a changed full_name (all white space) and refuses it when nothing is left:
--   'AQS: enter a display name' (SQLSTATE 23514, check_violation).
-- An unchanged name is left exactly as it is, so updates of other columns never trip on an older blank.
--
-- What does not change: a new account may still start with an empty name (0002's sign-up trigger stores ''
-- when the identity provider gives none; certificates keep their fallback). Who may edit the name (only
-- the person, column grant of 0002), the 200-character limit, the id/created_at rules, DELETE and
-- TRUNCATE refusals, updated_at. No data change: there is no blank or untrimmed name on staging.
-- Rollback: supabase/rollbacks/0043_profile_name_required.rollback.sql (restores 0002's function).
-- =============================================================================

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
  -- 0043 (UAT-D02): a changed name is trimmed and may not be blank. Every kind of white space is
  -- trimmed (tabs, line breaks, no-break spaces), as the page's String.trim() does; btrim alone
  -- removes only spaces.
  if new.full_name is distinct from old.full_name then
    new.full_name := regexp_replace(new.full_name, '^[\s\u00a0\u2007\u202f\ufeff]+|[\s\u00a0\u2007\u202f\ufeff]+$', '', 'g');
    if new.full_name = '' then
      raise exception 'AQS: enter a display name' using errcode = '23514';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
