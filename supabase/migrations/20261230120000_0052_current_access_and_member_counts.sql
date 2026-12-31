-- =============================================================================
-- 0052: quiz reviews follow current course access; certificate counts cover current members.
--
-- Why: public.quiz_review checked only the reveal rule (G6, G7), so a learner who could no longer open the
-- course (removed from the organization, or the organization suspended) could still read its answers.
-- public.certificate_templates counted every certificate a template had issued, public learners and former
-- members included, while public.org_certificates lists current members only (G1, L8).
--
-- What it changes: quiz_review first asks authz.can_view_course_content, as my_quiz_status does (F5, P11);
-- the issued count of certificate_templates covers current active members only.
-- Who: learners reviewing a quiz; Organization Admins reading their certificate templates.
-- What does not change: the reveal rule and its message, learners' own attempts, archived courses (L13), public
-- courses a person enrolled in themselves; existing tables, data, return types and privileges.
-- Rollback: supabase/rollbacks/0052_current_access_and_member_counts.rollback.sql
-- =============================================================================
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
  if not found or not authz.can_view_course_content(v_quiz.course_id) then
    raise exception 'AQS: not permitted' using errcode = '42501';
  end if;
  if not coalesce(private.quiz_reveal_allowed(p_quiz, v_uid), false) then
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
           (select count(*)::integer from public.certificates c
             where c.template_id = t.id
               and private.person_is_active_org_member(c.user_id, p_org))
      from public.certificate_templates t
     where t.org_id = p_org
     order by t.is_active desc, t.created_at desc, t.id;
end;
$$;
