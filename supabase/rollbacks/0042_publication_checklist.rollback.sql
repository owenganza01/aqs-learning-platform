-- Rollback of 0042: restores request_course_publication of 0019 and removes the checklist. No data change.
begin;

create or replace function public.request_course_publication(p_course uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_active_user();
  v_course  public.courses := private.lock_course_for_edit(p_course);
  v_missing text;
  v_cause   text;
begin
  if not exists (select 1 from public.lessons where course_id = p_course) then
    raise exception 'AQS: a course needs at least one lesson before it can be published' using errcode = '22023';
  end if;
  if exists (select 1 from public.course_modules m where m.course_id = p_course
              and not exists (select 1 from public.lessons l where l.module_id = m.id)) then
    raise exception 'AQS: every module needs at least one lesson' using errcode = '22023';
  end if;
  if exists (select 1 from public.lessons l where l.course_id = p_course and l.type = 'quiz'
              and not exists (select 1 from public.quizzes q join public.quiz_questions qq on qq.quiz_id = q.id
                               where q.lesson_id = l.id)) then
    raise exception 'AQS: every quiz lesson needs a quiz with at least one question' using errcode = '22023';
  end if;
  if exists (select 1 from public.quiz_questions qq where qq.course_id = p_course
              and (select count(*) from public.quiz_options o where o.question_id = qq.id) < 2) then
    raise exception 'AQS: every quiz question needs at least two options' using errcode = '22023';
  end if;
  if exists (select 1 from public.quiz_questions qq where qq.course_id = p_course
              and ((qq.type = 'single' and (select count(*) from public.quiz_options o join public.quiz_option_keys k on k.option_id = o.id
                                             where o.question_id = qq.id and k.is_correct) <> 1)
                   or (qq.type = 'multiple' and (select count(*) from public.quiz_options o join public.quiz_option_keys k on k.option_id = o.id
                                                  where o.question_id = qq.id and k.is_correct) < 1))) then
    raise exception 'AQS: a single-choice question needs exactly one correct option; a multiple-choice question at least one' using errcode = '22023';
  end if;
  if exists (select 1 from public.lessons l where l.course_id = p_course and l.type = 'video'
              and not exists (select 1 from public.lesson_contents b where b.lesson_id = l.id
                                and (b.video_path is not null or b.youtube_id is not null))) then
    raise exception 'AQS: every video lesson needs a video' using errcode = '22023';
  end if;
  if v_course.visibility <> 'public'
     and exists (select 1 from public.lesson_contents b where b.course_id = p_course and b.youtube_id is not null) then
    raise exception 'AQS: YouTube videos are allowed only in public courses (P16)' using errcode = '22023';
  end if;
  if v_course.thumbnail_path is not null
     and (v_course.thumbnail_path like 'course-thumbnails/%') <> (v_course.visibility = 'public') then
    raise exception 'AQS: the visibility changed after the thumbnail was added; add the thumbnail again (T8)' using errcode = '22023';
  end if;
  if exists (select 1 from public.lessons where course_id = p_course and is_preview)
     and v_course.visibility <> 'public' then
    raise exception 'AQS: remove the previews or make the course public (L3)' using errcode = '22023';
  end if;
  -- 0018 (N2): every referenced file must exist in Storage (checked after the 0010 rules, so
  -- their messages keep precedence).
  select l.title into v_missing
    from public.lesson_contents b join public.lessons l on l.id = b.lesson_id
   where b.course_id = p_course and b.video_path is not null
     and not private.storage_object_exists('course-video', b.video_path)
   order by l.position limit 1;
  if v_missing is not null then
    raise exception 'AQS: the video of the lesson "%" is missing; upload it again', v_missing using errcode = '22023';
  end if;
  select r.file_name into v_missing
    from public.lesson_resources r
   where r.course_id = p_course
     and not private.storage_object_exists('course-files', r.storage_path)
   order by r.file_name limit 1;
  if v_missing is not null then
    raise exception 'AQS: the file "%" is missing; remove it or upload it again', v_missing using errcode = '22023';
  end if;
  if v_course.thumbnail_path is not null
     and not private.storage_object_exists(split_part(v_course.thumbnail_path, '/', 1),
                                           substr(v_course.thumbnail_path, strpos(v_course.thumbnail_path, '/') + 1)) then
    raise exception 'AQS: the course thumbnail is missing; add it again or remove it' using errcode = '22023';
  end if;
  -- End of the 0018 check.
  -- 0019 (D39 #1-3): in a public course every video lesson shows the YouTube video of its master
  -- submission, which passed gate 1 and gate 2; no public video lesson uses stored video.
  if v_course.visibility = 'public' then
    select l.title, case when b.video_path is not null then 'stored' else 'review' end into v_missing, v_cause
      from public.lessons l
      left join public.lesson_contents b on b.lesson_id = l.id
     where l.course_id = p_course and l.type = 'video'
       and (b.video_path is not null
            or not exists (select 1 from public.video_submissions s
                            where s.lesson_id = l.id and s.is_master and s.status = 'published'
                              and s.youtube_id = b.youtube_id))
     order by l.position limit 1;
    if v_cause = 'stored' then
      raise exception 'AQS: public courses show video through the AQS YouTube channel; submit the video of the lesson "%" for AQS review (D39)', v_missing
        using errcode = '22023';
    elsif v_cause = 'review' then
      raise exception 'AQS: the video of the lesson "%" has not passed AQS review and publication verification (D39)', v_missing
        using errcode = '22023';
    end if;
  else
    -- 0019 (D39 #7, P22): in an organisation-only course every stored video has a timed caption
    -- track, confirmed after its latest upload by an Organization Admin who is not the requester.
    select l.title,
           case when t.lesson_id is null then 'missing'
                when t.confirmed_by is null or t.confirmed_video_path is distinct from b.video_path
                     or t.confirmed_caption_path is distinct from t.caption_path then 'unconfirmed'
                else 'self' end
      into v_missing, v_cause
      from public.lesson_contents b
      join public.lessons l on l.id = b.lesson_id
      left join public.lesson_caption_tracks t on t.lesson_id = b.lesson_id
     where b.course_id = p_course and b.video_path is not null
       and (t.lesson_id is null or t.confirmed_by is null
            or t.confirmed_video_path is distinct from b.video_path
            or t.confirmed_caption_path is distinct from t.caption_path
            or t.confirmed_by = v_uid)
     order by l.position limit 1;
    if v_cause = 'missing' then
      raise exception 'AQS: the video of the lesson "%" needs a timed caption file (D39)', v_missing using errcode = '22023';
    elsif v_cause = 'unconfirmed' then
      raise exception 'AQS: the captions of the lesson "%" must be confirmed by an Organization Admin after the latest upload (D39)', v_missing
        using errcode = '22023';
    elsif v_cause = 'self' then
      raise exception 'AQS: you confirmed the captions of the lesson "%"; another Organization Admin must confirm them before you request publication (P22)', v_missing
        using errcode = '22023';
    end if;
  end if;
  -- End of the 0019 check.
  update public.courses
     set publication_requested_by = v_uid, publication_requested_at = now(), updated_at = now()
   where id = p_course;
  perform private.course_audit('course.publication_request', v_course);
end;
$$;

drop function public.course_publication_checklist(uuid);
drop function private.course_publication_problems(uuid, uuid);

commit;
