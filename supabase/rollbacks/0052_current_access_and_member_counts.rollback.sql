-- Rollback of 0052: restores 0009's public.quiz_review (the reveal rule only) and 0026's public.certificate_templates
-- (the issued count includes everyone). No data change.
begin;

create or replace function public.quiz_review(p_quiz uuid)
returns table (question_id uuid, option_id uuid, is_correct boolean, selected_in_best_attempt boolean, explanation text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_active_user();
  v_quiz public.quizzes;
  v_best uuid;
begin
  select * into v_quiz from public.quizzes where id = p_quiz;
  if not found or not coalesce(private.quiz_reveal_allowed(p_quiz, v_uid), false) then
    raise exception 'AQS: answers are not available for this quiz (G6, G7)' using errcode = '42501';
  end if;
  select a.id into v_best from public.quiz_attempts a
   where a.quiz_id = p_quiz and a.user_id = v_uid
   order by a.score desc, a.attempt_number desc limit 1;
  return query
    select o.question_id, o.id, k.is_correct,
           exists (select 1 from public.quiz_attempt_answers x where x.attempt_id = v_best and x.option_id = o.id),
           e.body
      from public.quiz_options o
      join public.quiz_option_keys k on k.option_id = o.id
      join public.quiz_questions qq  on qq.id = o.question_id
      left join public.quiz_question_explanations e on e.question_id = o.question_id
     where o.quiz_id = p_quiz
     order by qq.position, o.position;
end;
$$;

create or replace function public.certificate_templates(p_org uuid)
returns table (
  id              uuid,
  name            text,
  kind            text,
  page_width      numeric,
  page_height     numeric,
  placements      jsonb,
  date_locale     text,
  is_active       boolean,
  file_size_bytes bigint,
  created_at      timestamptz,
  updated_at      timestamptz,
  issued          integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_active_user();
  if not private.caller_manages_certificates(p_org) then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  return query
    select t.id, t.name, t.kind, t.page_width, t.page_height, t.placements, t.date_locale, t.is_active,
           t.file_size_bytes, t.created_at, t.updated_at,
           (select count(*)::integer from public.certificates c where c.template_id = t.id)
      from public.certificate_templates t
     where t.org_id = p_org
     order by t.is_active desc, t.created_at desc, t.id;
end;
$$;

commit;
