-- =============================================================================
-- Tests for migration 0045 (UAT-D02: a display name cannot be changed to blank).
-- Identity simulated as the Data API does it; synthetic data; the whole file is rolled back.
--
-- People: N1 7d1 (signed up with a name), N2 7d2 (signed up without one: profile name '').
-- Checks: a person cannot change their name to empty or whitespace (23514, AQS message, nothing changes);
-- a changed name is stored trimmed; 1 and 200 characters are accepted, 201 still refused (0002);
-- an account created without a name still gets a profile; updates that leave the name alone still work
-- for a profile whose name is blank; the person may still edit only their own name.
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
             join pg_depend d on d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e'
             join pg_extension e on e.oid = d.refobjid and e.extname = 'pgtap'
  loop execute format('grant execute on function %s to anon, authenticated, service_role', f); end loop;
end $$;

select plan(16);

insert into auth.users (id, email, raw_user_meta_data) values
  ('7d100000-0000-4000-8000-000000000001', 'zz-n1@example.test', '{"full_name": "ZZ Name One"}'),
  ('7d200000-0000-4000-8000-000000000002', 'zz-n2@example.test', '{}');

-- A new account may still start without a name (0002's sign-up trigger; certificates keep their fallback).
select is((select full_name from public.profiles where id = '7d200000-0000-4000-8000-000000000002'), '',
  'an account created without a name still gets a profile, with an empty name');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "7d100000-0000-4000-8000-000000000001", "role": "authenticated"}', true);

select throws_ok($$ update public.profiles set full_name = '' where id = '7d100000-0000-4000-8000-000000000001' $$,
  '23514', 'AQS: enter a display name', 'an empty name is refused with an AQS message (23514)');
select throws_ok($$ update public.profiles set full_name = E'   \t ' where id = '7d100000-0000-4000-8000-000000000001' $$,
  '23514', 'AQS: enter a display name', 'a name of only spaces and tabs is refused');
select throws_ok($$ update public.profiles set full_name = E'\n\r ' || chr(160) || chr(8239) where id = '7d100000-0000-4000-8000-000000000001' $$,
  '23514', 'AQS: enter a display name', 'a name of only line breaks and no-break spaces is refused');
select is((select full_name from public.profiles where id = '7d100000-0000-4000-8000-000000000001'), 'ZZ Name One',
  'after the refusals the name is unchanged');
update public.profiles set full_name = E'\t ZZ Tabbed One\n' || chr(160) where id = '7d100000-0000-4000-8000-000000000001';
select is((select full_name from public.profiles where id = '7d100000-0000-4000-8000-000000000001'), 'ZZ Tabbed One',
  'tabs, line breaks and no-break spaces around a name are trimmed too');

update public.profiles set full_name = '  ZZ Renamed One  ' where id = '7d100000-0000-4000-8000-000000000001';
select is((select full_name from public.profiles where id = '7d100000-0000-4000-8000-000000000001'), 'ZZ Renamed One',
  'a changed name is stored trimmed');
update public.profiles set full_name = 'Z' where id = '7d100000-0000-4000-8000-000000000001';
select is((select full_name from public.profiles where id = '7d100000-0000-4000-8000-000000000001'), 'Z',
  'a one-character name is accepted');
update public.profiles set full_name = repeat('z', 200) where id = '7d100000-0000-4000-8000-000000000001';
select is((select char_length(full_name) from public.profiles where id = '7d100000-0000-4000-8000-000000000001'), 200,
  'a 200-character name is accepted');
select throws_ok($$ update public.profiles set full_name = repeat('z', 201) where id = '7d100000-0000-4000-8000-000000000001' $$,
  '23514', null, 'a 201-character name is still refused (0002)');
select lives_ok($$ update public.profiles set full_name = '  ' || repeat('z', 200) || '  ' where id = '7d100000-0000-4000-8000-000000000001' $$,
  'surrounding spaces do not count toward the 200 characters (trimmed first)');

-- Another person's name: still silently untouched (row rule), even a blank attempt.
update public.profiles set full_name = '' where id = '7d200000-0000-4000-8000-000000000002';
update public.profiles set full_name = 'ZZ Hijack' where id = '7d200000-0000-4000-8000-000000000002';

-- N2, whose profile name is blank from sign-up, can set a name, and cannot blank it again.
select set_config('request.jwt.claims', '{"sub": "7d200000-0000-4000-8000-000000000002", "role": "authenticated"}', true);
select is((select full_name from public.profiles where id = '7d200000-0000-4000-8000-000000000002'), '',
  'another person''s update attempts changed nothing');
select lives_ok($$ update public.profiles set full_name = '' where id = '7d200000-0000-4000-8000-000000000002' $$,
  'writing back the same blank name (no change) is not refused, so older blank profiles never block an update');
update public.profiles set full_name = 'ZZ Name Two' where id = '7d200000-0000-4000-8000-000000000002';
select is((select full_name from public.profiles where id = '7d200000-0000-4000-8000-000000000002'), 'ZZ Name Two',
  'a person who signed up without a name can set one');
select throws_ok($$ update public.profiles set full_name = ' ' where id = '7d200000-0000-4000-8000-000000000002' $$,
  '23514', 'AQS: enter a display name', 'and cannot blank it again');
reset role;

-- The guard still keeps its earlier duties.
select throws_ok($$ delete from public.profiles where id = '7d200000-0000-4000-8000-000000000002' $$,
  'P0001', 'AQS: profiles are never deleted (decision F8); deactivate and anonymize instead', 'profiles are still never deleted (F8)');

select * from finish();
rollback;
