-- =============================================================================
-- Tests for migration 0053, part 1: safer changes to a course (issues 63, 76, 81 and 84). Synthetic data; rolled back.
-- People: PA 8a0 | Org A: AADM 8a1 and AADM2 8a5 org admins, AINS 8a2 instructor (course staff), OINS 8a3 instructor,
--   AL 8a4 learner | Org B: BADM 8a6 org admin. Course D is a draft, course C is published (both Org A).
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
create function pg_temp.act_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.id(p_name text) returns uuid language sql as $$ select current_setting('t.' || p_name)::uuid $$;
create function pg_temp.u(p text) returns uuid language sql as $$ select ('00000000-0000-4000-8000-000000000' || p)::uuid $$;
create function pg_temp.p12_accept(p_org uuid, p_admin uuid) returns void language sql security definer as $p12$
  insert into public.invitations (org_id, email, role, token_hash, status, invited_by, accepted_by, accepted_at)
  select p_org, p.email, 'org_admin', sha256(convert_to('p12-fixture-' || p_org::text || p_admin::text, 'UTF8')),
         'accepted', p_admin, p_admin, now()
    from public.profiles p where p.id = p_admin;
$p12$;
grant execute on all functions in schema pg_temp to anon, authenticated;
-- What a call answers: 'ok', or the code and the words of its refusal. Nothing it did is kept.
create function pg_temp.answer(p_who text, p_sql text) returns text language plpgsql as $$
begin
  perform pg_temp.act_as(pg_temp.u(p_who));
  execute p_sql;
  raise exception 'undo' using errcode = 'ZZ001';
exception
  when sqlstate 'ZZ001' then return 'ok';
  when others then return sqlstate || ' ' || sqlerrm;
end $$;
create function pg_temp.propose(p_target text, p_id text, p_text text) returns text language sql as $$
  select pg_temp.answer('8a2', format('select public.propose_course_correction(%L, pg_temp.id(%L), %L, ''typo'', true)', p_target, p_id, p_text))
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

select plan(99);

insert into auth.users (id, email, raw_user_meta_data) values
  (pg_temp.u('8a0'), 'spa@safer.example.test',  '{"full_name": "Pat Platform"}'),
  (pg_temp.u('8a1'), 'sadm@safer.example.test', '{"full_name": "Ada Admin"}'),
  (pg_temp.u('8a5'), 'sad2@safer.example.test', '{"full_name": "Abe Admin"}'),
  (pg_temp.u('8a2'), 'sins@safer.example.test', '{"full_name": "Ina Instructor"}'),
  (pg_temp.u('8a3'), 'soth@safer.example.test', '{"full_name": "Otto Instructor"}'),
  (pg_temp.u('8a4'), 'slea@safer.example.test', '{"full_name": "Lea Learner"}'),
  (pg_temp.u('8a6'), 'sbad@safer.example.test', '{"full_name": "Bea Admin"}');
select private.grant_platform_admin(pg_temp.u('8a0'), 'AQS Owner (test)', 'PA for safer change tests');

set local role authenticated;
select pg_temp.act_as(pg_temp.u('8a0'));
select set_config('t.org_a', public.create_organization('Safer Org A', 'safer-org-a')::text, true);
select set_config('t.org_b', public.create_organization('Safer Org B', 'safer-org-b')::text, true);
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('8a1'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('8a5'), 'org_admin');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('8a2'), 'instructor');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('8a3'), 'instructor');
select public.grant_org_role(pg_temp.id('org_a'), pg_temp.u('8a4'), 'learner');
select public.grant_org_role(pg_temp.id('org_b'), pg_temp.u('8a6'), 'org_admin');
select pg_temp.p12_accept(pg_temp.id('org_a'), pg_temp.u('8a1'));
select pg_temp.p12_accept(pg_temp.id('org_b'), pg_temp.u('8a6'));
select public.set_organization_status(pg_temp.id('org_a'), 'active');
select public.set_organization_status(pg_temp.id('org_b'), 'active');

select pg_temp.act_as(pg_temp.u('8a2'));
select set_config('t.d',  public.create_course(pg_temp.id('org_a'), 'Draft course', 'safer-draft')::text, true);
select set_config('t.dm', public.add_course_module(pg_temp.id('d'), 'Module')::text, true);
select set_config('t.r',  public.add_lesson(pg_temp.id('dm'), 'First title', 'reading')::text, true);
select set_config('t.n',  public.add_lesson(pg_temp.id('dm'), 'No text yet', 'reading')::text, true);
select set_config('t.dq', public.add_lesson(pg_temp.id('dm'), 'Quiz', 'quiz')::text, true);
select public.set_lesson_body(pg_temp.id('r'), 'First text');

-- 84. The text of a lesson: saved only over the version the person had opened ------------------------
select lives_ok($$ select public.set_lesson_body(pg_temp.id('r'), 'Second text', 'First text') $$, 'the text is saved over the version that was opened');
select throws_ok($$ select public.set_lesson_body(pg_temp.id('r'), 'Third text', 'First text') $$,
  'PT409', 'AQS: this lesson has a newer version, so your changes are not saved yet', 'a text opened before a newer one was saved is refused');
select is((select body from public.lesson_contents where lesson_id = pg_temp.id('r')), 'Second text', 'and the newer text stays');
select lives_ok($$ select public.set_lesson_body(pg_temp.id('r'), 'Second text', 'First text') $$, 'the same save sent again after a lost reply is accepted');
select lives_ok($$ select public.set_lesson_body(pg_temp.id('r'), 'Third text', 'Second text') $$, 'naming the newer version replaces it');
select lives_ok($$ select public.set_lesson_body(pg_temp.id('r'), 'Fourth text') $$, 'without an expected version it works as before');
select is((select body from public.lesson_contents where lesson_id = pg_temp.id('r')), 'Fourth text', 'and saves');
select lives_ok($$ select public.set_lesson_body(pg_temp.id('n'), 'Something', '') $$, 'a lesson without text yet counts as empty');
select throws_ok($$ select public.set_lesson_body(pg_temp.id('n'), 'Something else', '') $$, 'PT409', null, 'and no longer once it has text');
select throws_ok($$ select public.set_lesson_body(pg_temp.id('dq'), 'Text', '') $$, '22023', 'AQS: quiz lessons have no text body', 'a quiz lesson still has no text');

-- 84. The title of a lesson ----------------------------------------------------------------------------
select lives_ok($$ select public.rename_lesson(pg_temp.id('r'), 'Second title', 'First title') $$, 'the title is saved over the one that was opened');
select throws_ok($$ select public.rename_lesson(pg_temp.id('r'), 'Third title', 'First title') $$,
  'PT409', 'AQS: this lesson has a newer version, so your changes are not saved yet', 'a title opened before a newer one was saved is refused');
select is((select title from public.lessons where id = pg_temp.id('r')), 'Second title', 'and the newer title stays');
select lives_ok($$ select public.rename_lesson(pg_temp.id('r'), ' Second title ', 'First title') $$, 'the same title sent again is accepted, spaces around it aside');
select lives_ok($$ select public.rename_lesson(pg_temp.id('r'), 'Next title', ' Second title ') $$, 'also around the expected one, which an app may still hold as it was typed');
select lives_ok($$ select public.rename_lesson(pg_temp.id('r'), 'Third title') $$, 'without an expected title it works as before');
select is((select title from public.lessons where id = pg_temp.id('r')), 'Third title', 'and saves');

-- 84. Rights: the expected version never helps, and never tells anyone anything
select is(pg_temp.answer(who, $$ select public.set_lesson_body(pg_temp.id('r'), 'x', 'wrong') $$), '42501 AQS: not permitted', who || ' may not save a text, and is not told of a newer one')
  from unnest(array['8a0', '8a1', '8a3', '8a4', '8a6']) who;
select is(pg_temp.answer(who, $$ select public.rename_lesson(pg_temp.id('r'), 'x', 'wrong') $$), '42501 AQS: not permitted', who || ' may not rename a lesson, and is not told of a newer title')
  from unnest(array['8a0', '8a1', '8a3', '8a4', '8a6']) who;
select is(pg_temp.answer('8a2', $$ select public.set_lesson_body(gen_random_uuid(), 'x', 'y') $$), '42501 AQS: not permitted', 'an unknown lesson is refused like any other');
select is(pg_temp.answer('8a2', $$ select public.rename_lesson(gen_random_uuid(), 'x', 'y') $$), '42501 AQS: not permitted', 'also for its title');
reset role;
select set_eq($$ select p.proname || '(' || oidvectortypes(p.proargtypes) || ')', r.rolname::text
                   from pg_proc p cross join (values ('anon'), ('authenticated'), ('service_role')) r(rolname)
                  where p.pronamespace = 'public'::regnamespace and p.proname in ('rename_lesson', 'set_lesson_body')
                    and has_function_privilege(r.rolname, p.oid, 'EXECUTE') $$,
  $$ values ('rename_lesson(uuid, text, text)', 'authenticated'), ('set_lesson_body(uuid, text, text)', 'authenticated') $$,
  'one version of each function, for signed-in people only');

-- 84. Course details: what is left out stays as it is --------------------------------------------------
set local role authenticated;
select pg_temp.act_as(pg_temp.u('8a2'));
create function pg_temp.details() returns text language sql as $$
  select concat_ws('|', title, summary, visibility, enrollment_policy) from public.courses where id = pg_temp.id('d') $$;
select public.update_course_details(pg_temp.id('d'), 'Draft course', 'A summary', 'public', 'open');
select lives_ok($$ select public.update_course_details(pg_temp.id('d'), ' New title ', 'New summary', null, null) $$, 'title and summary are saved alone');
select is(pg_temp.details(), 'New title|New summary|public|open', 'and who can take the course stays as it was');
select lives_ok($$ select public.update_course_details(pg_temp.id('d'), null, null, 'organization', 'assigned') $$, 'who can take the course is saved alone');
select is(pg_temp.details(), 'New title|New summary|organization|assigned', 'and title and summary stay as they were');
select lives_ok($$ select public.update_course_details(pg_temp.id('d'), null, '', null, null) $$, 'a summary can still be emptied');
select is(pg_temp.details(), 'New title||organization|assigned', 'and nothing else changes');
reset role;
select is((select detail - 'course_id' from private.organization_audit where action = 'course.update_details' order by id desc limit 1),
  '{"visibility": "organization", "enrollment_policy": "assigned"}'::jsonb, 'the record names what holds now, also when it was left out');
set local role authenticated;
select is(pg_temp.answer('8a3', $$ select public.update_course_details(pg_temp.id('d'), 'x', null, null, null) $$), '42501 AQS: not permitted', 'an instructor who is not course staff may not');

-- A published course with an empty summary --------------------------------------------------------------
select pg_temp.act_as(pg_temp.u('8a2'));
select set_config('t.c',  public.create_course(pg_temp.id('org_a'), 'Publishd course', 'safer-published')::text, true);
select set_config('t.m',  public.add_course_module(pg_temp.id('c'), 'Module')::text, true);
select set_config('t.l',  public.add_lesson(pg_temp.id('m'), 'Lesson', 'reading')::text, true);
select public.set_lesson_body(pg_temp.id('l'), 'Teh text');
select set_config('t.ql', public.add_lesson(pg_temp.id('m'), 'Quiz', 'quiz')::text, true);
select set_config('t.q',  public.set_quiz_settings(pg_temp.id('ql'), null, null, null, null)::text, true);
select set_config('t.q1', public.add_quiz_question(pg_temp.id('q'), 'Wht is 2+2?', 'single')::text, true);
select set_config('t.o4', public.add_quiz_option(pg_temp.id('q1'), 'Foru', true)::text, true);
select public.add_quiz_option(pg_temp.id('q1'), 'Five', false);
select public.set_question_explanation(pg_temp.id('q1'), 'Two adn two.');
select public.request_course_publication(pg_temp.id('c'));
select pg_temp.act_as(pg_temp.u('8a1'));
select public.approve_course_publication(pg_temp.id('c'));

-- 76. A correction keeps to the limits of its text and never empties it ---------------------------------
select is(pg_temp.propose(t, i, x), '22023 AQS: write the corrected text; a correction cannot leave it empty', t || ': ' || what || ' is refused')
  from (values ('course_title', 'c', '', 'an empty text'), ('module_title', 'm', '   ', 'only spaces'), ('lesson_title', 'l', '', 'an empty text'),
               ('lesson_body', 'l', '', 'an empty text'), ('lesson_body', 'l', E'  \n\n ', 'only spaces and blank lines'), ('course_summary', 'c', '  ', 'only spaces'),
               ('quiz_question_prompt', 'q1', '', 'an empty text'), ('quiz_option_label', 'o4', '', 'an empty text'),
               ('question_explanation', 'q1', '', 'an empty text')) v(t, i, x, what);
select is(pg_temp.propose(t, i, repeat('x', n)), '22023 AQS: the corrected text needs ' || needs || ' characters', format('%s: %s is refused', t, n))
  from (values ('course_title', 'c', 1, '2 to 200'), ('course_title', 'c', 201, '2 to 200'), ('module_title', 'm', 201, '1 to 200'),
               ('lesson_title', 'l', 201, '1 to 200'), ('course_summary', 'c', 2001, '1 to 2,000'), ('lesson_body', 'l', 200001, '1 to 200,000'),
               ('quiz_question_prompt', 'q1', 2001, '1 to 2,000'), ('quiz_option_label', 'o4', 501, '1 to 500'),
               ('question_explanation', 'q1', 5001, '1 to 5,000')) v(t, i, n, needs);
select is(pg_temp.propose(t, i, repeat('x', n)), 'ok', format('%s: %s is accepted', t, n))
  from (values ('course_title', 'c', 2), ('course_title', 'c', 200), ('module_title', 'm', 1), ('lesson_title', 'l', 200), ('course_summary', 'c', 2000),
               ('lesson_body', 'l', 200000), ('quiz_question_prompt', 'q1', 2000), ('quiz_option_label', 'o4', 500), ('question_explanation', 'q1', 5000)) v(t, i, n);
-- Characters that show nothing do not count as text, whatever character table the server uses.
select is(pg_temp.propose(t, i, x), want, t || ': ' || what)
  from (values ('lesson_body', 'l', U&'\200B', 'a zero-width space is refused', '22023 AQS: write the corrected text; a correction cannot leave it empty'),
               ('course_title', 'c', U&'\2060\FEFF', 'a word joiner and a byte order mark are refused', '22023 AQS: write the corrected text; a correction cannot leave it empty'),
               ('quiz_option_label', 'o4', U&'\200B\00AD', 'a zero-width space and a soft hyphen are refused', '22023 AQS: write the corrected text; a correction cannot leave it empty'),
               ('module_title', 'm', U&'\00A0\3000', 'only wide and fixed spaces are refused', '22023 AQS: write the corrected text; a correction cannot leave it empty'),
               ('course_summary', 'c', U&'\2003\2028', 'an em space and a line separator are refused', '22023 AQS: write the corrected text; a correction cannot leave it empty'),
               ('course_title', 'c', E'A\n', 'one letter and a line break are refused', '22023 AQS: the corrected text needs 2 to 200 characters'),
               ('course_title', 'c', U&'A\200B', 'one letter and a zero-width space are refused', '22023 AQS: the corrected text needs 2 to 200 characters'),
               ('quiz_option_label', 'o4', '42', 'a number is accepted', 'ok'),
               ('quiz_option_label', 'o4', U&'\2026', 'an ellipsis is accepted', 'ok'),
               ('quiz_option_label', 'o4', '%', 'a percent sign is accepted', 'ok'),
               ('lesson_body', 'l', U&'\2764\FE0F', 'one emoji is accepted', 'ok'),
               ('lesson_body', 'l', U&'\0646\200C\0627', 'letters joined by an invisible character are accepted', 'ok')) v(t, i, x, what, want);
-- Undoing an approved correction stays possible, also back to an empty text.
select pg_temp.act_as(pg_temp.u('8a2'));
select set_config('t.k1', public.propose_course_correction('course_summary', pg_temp.id('c'), 'A summary', 'typo', true)::text, true);
select pg_temp.act_as(pg_temp.u('8a1'));
select public.decide_course_correction(pg_temp.id('k1'), true);
select pg_temp.act_as(pg_temp.u('8a2'));
select lives_ok($$ select set_config('t.k2', public.propose_correction_revert(pg_temp.id('k1'))::text, true) $$, 'undoing a correction may go back to an empty text');
select pg_temp.act_as(pg_temp.u('8a1'));
select public.decide_course_correction(pg_temp.id('k2'), true);
select is((select summary from public.courses where id = pg_temp.id('c')), '', 'and does when it is approved');

-- 81. The three texts of a quiz, from proposal to approval ------------------------------------------------
select pg_temp.act_as(pg_temp.u('8a2'));
select set_config('t.k3', public.propose_course_correction('quiz_question_prompt', pg_temp.id('q1'), 'What is 2+2?', 'typo', true)::text, true);
select set_config('t.k4', public.propose_course_correction('quiz_option_label', pg_temp.id('o4'), 'Four', 'typo', true)::text, true);
select set_config('t.k5', public.propose_course_correction('question_explanation', pg_temp.id('q1'), 'Two and two.', 'typo', true)::text, true);
select pg_temp.act_as(pg_temp.u('8a1'));
select public.decide_course_correction(pg_temp.id(k), true) from unnest(array['k3', 'k4', 'k5']) k;
select pg_temp.act_as(pg_temp.u('8a2'));
select results_eq($$ select q.prompt, o.label, k.is_correct, e.body
                       from public.quiz_questions q join public.quiz_options o on o.question_id = q.id join public.quiz_option_keys k on k.option_id = o.id
                       join public.quiz_question_explanations e on e.question_id = q.id where o.id = pg_temp.id('o4') $$,
  $$ values ('What is 2+2?', 'Four', true, 'Two and two.') $$, 'an approved question, answer and explanation are applied; the right answer stays right');

-- 63. Course staff of a published course ------------------------------------------------------------------
select is(pg_temp.answer(who, $$ select public.add_course_staff(pg_temp.id('c'), pg_temp.u('8a3')) $$), want, 'published course: adding staff, ' || who)
  from (values ('8a1', 'ok'), ('8a2', '42501 AQS: not permitted'), ('8a4', '42501 AQS: not permitted'),
               ('8a6', '42501 AQS: not permitted'), ('8a0', '42501 AQS: not permitted')) v(who, want);
select pg_temp.act_as(pg_temp.u('8a1'));
select public.add_course_staff(pg_temp.id('c'), pg_temp.u('8a3'));
select pg_temp.act_as(pg_temp.u('8a2'));
select set_config('t.k6', public.propose_course_correction('lesson_body', pg_temp.id('l'), 'The text', 'typo', true)::text, true);
select is(pg_temp.answer('8a3', $$ select public.remove_course_staff(pg_temp.id('c'), pg_temp.u('8a2')) $$), '42501 AQS: not permitted', 'course staff may not remove one another');
select pg_temp.act_as(pg_temp.u('8a1'));
select lives_ok($$ select public.remove_course_staff(pg_temp.id('c'), pg_temp.u('8a2')) $$, 'an admin removes a person from a published course');
select is(pg_temp.propose('module_title', 'm', 'Module one'), '42501 AQS: not permitted', 'who then may not propose corrections');
select pg_temp.act_as(pg_temp.u('8a5'));
select lives_ok($$ select public.decide_course_correction(pg_temp.id('k6'), true) $$, 'their waiting correction can still be decided by an admin');
select is((select body from public.lesson_contents where lesson_id = pg_temp.id('l')), 'The text', 'and is applied');

-- The last person of a published course
select pg_temp.act_as(pg_temp.u('8a1'));
select throws_ok($$ select public.remove_course_staff(pg_temp.id('c'), pg_temp.u('8a3')) $$, 'P0001',
  'AQS: add someone else first; a published course needs course staff', 'the last person of a published course stays');
select is((select count(*)::int from public.course_staff where course_id = pg_temp.id('c') and user_id = pg_temp.u('8a3')), 1, 'and is still on the staff');
select lives_ok($$ select public.remove_course_staff(pg_temp.id('c'), pg_temp.u('8a5')) $$, 'removing someone who is not on the staff still does nothing');
select is(pg_temp.answer('8a3', $$ select public.remove_course_staff(pg_temp.id('c'), pg_temp.u('8a3')) $$), '42501 AQS: not permitted', 'a person without the right is not told of the rule');
select public.add_course_staff(pg_temp.id('c'), pg_temp.u('8a2'));
select public.set_membership_status(pg_temp.id('org_a'), pg_temp.u('8a2'), 'suspended');
select is(pg_temp.answer('8a1', $$ select public.remove_course_staff(pg_temp.id('c'), pg_temp.u('8a3')) $$),
  'P0001 AQS: add someone else first; a published course needs course staff', 'someone whose membership is suspended does not count as the other person');
select lives_ok($$ select public.remove_course_staff(pg_temp.id('c'), pg_temp.u('8a2')) $$, 'and can be removed');

-- A draft keeps Q-07-14, and an archived course changes nothing
select lives_ok($$ select public.remove_course_staff(pg_temp.id('d'), pg_temp.u('8a2')) $$, 'the last person of a draft can be removed (Q-07-14)');
select public.add_course_staff(pg_temp.id('c'), pg_temp.u('8a5'));
select public.archive_course(pg_temp.id('c'), 'Out of date');
select throws_ok($$ select public.remove_course_staff(pg_temp.id('c'), pg_temp.u('8a5')) $$, 'P0001', 'AQS: an archived course has no staff changes', 'nobody is removed from an archived course');
select is(pg_temp.answer('8a3', $$ select public.remove_course_staff(pg_temp.id('c'), pg_temp.u('8a5')) $$), '42501 AQS: not permitted', 'a person without the right is not told that it is archived');

select * from finish();
rollback;
