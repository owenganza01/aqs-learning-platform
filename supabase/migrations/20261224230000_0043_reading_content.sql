-- =============================================================================
-- 0043 (WP-8, independent review of 24 December 2026): a reading lesson needs content.
--
-- Why: a course could be published with a reading lesson that holds nothing. The review requires
-- meaningful text or at least one valid attached file before publication.
--
-- What changes: private.course_publication_problems gains rule 15, 'reading_empty'. The proposal and the
-- "Ready to publish" checklist both read that list, so both apply it. Rules 1 to 14 are unchanged.
-- What does not change: who may propose, approve or edit; published and archived courses; saving a
-- draft; tables, row rules and data.
-- Rollback: supabase/rollbacks/0043_reading_content.rollback.sql (restores 0042's list).
-- =============================================================================

create or replace function private.course_publication_problems(p_course uuid, p_requester uuid)
returns table (rule int, code text, module_id uuid, lesson_id uuid, lesson_title text, detail text,
               module_position int, lesson_position int, message text)
language sql
stable
set search_path = ''
as $$
  with c as (
    select * from public.courses where id = p_course
  ), l as (
    select l.id, l.module_id, l.title, l.type, l.position, l.is_preview, m.position as module_position,
           b.video_path, b.youtube_id, coalesce(b.body, '') as body
      from public.lessons l
      join public.course_modules m on m.id = l.module_id
      left join public.lesson_contents b on b.lesson_id = l.id
     where l.course_id = p_course
  ), q as (
    select qq.id, qq.prompt, qq.type, qq.position, z.lesson_id,
           (select count(*) from public.quiz_options o where o.question_id = qq.id) as options,
           (select count(*) from public.quiz_options o join public.quiz_option_keys k on k.option_id = o.id
             where o.question_id = qq.id and k.is_correct) as correct
      from public.quiz_questions qq
      join public.quizzes z on z.id = qq.quiz_id
     where qq.course_id = p_course
  )
  select 1, 'no_lessons', null::uuid, null::uuid, null::text, null::text, null::int, null::int,
         'a course needs at least one lesson before it can be published'
    from c where not exists (select 1 from l)
  union all
  select 2, 'module_empty', m.id, null, null, m.title, m.position, null,
         'every module needs at least one lesson'
    from public.course_modules m
   where m.course_id = p_course and exists (select 1 from l) and not exists (select 1 from l where l.module_id = m.id)
  union all
  select 3, 'quiz_empty', l.module_id, l.id, l.title, null, l.module_position, l.position,
         'every quiz lesson needs a quiz with at least one question'
    from l where l.type = 'quiz' and not exists (select 1 from q where q.lesson_id = l.id)
  union all
  select 4, 'question_options', l.module_id, l.id, l.title, q.prompt, l.module_position, l.position,
         'every quiz question needs at least two options'
    from q join l on l.id = q.lesson_id where q.options < 2
  union all
  select 5, 'question_correct', l.module_id, l.id, l.title, q.prompt, l.module_position, l.position,
         'a single-choice question needs exactly one correct option; a multiple-choice question at least one'
    from q join l on l.id = q.lesson_id
   where q.options >= 2 and ((q.type = 'single' and q.correct <> 1) or (q.type = 'multiple' and q.correct < 1))
  union all
  select 6, 'video_missing', l.module_id, l.id, l.title, null, l.module_position, l.position,
         'every video lesson needs a video'
    from l where l.type = 'video' and l.video_path is null and l.youtube_id is null
  union all
  select 7, 'youtube_not_public', l.module_id, l.id, l.title, null, l.module_position, l.position,
         'YouTube videos are allowed only in public courses (P16)'
    from l, c where c.visibility <> 'public' and l.youtube_id is not null
  union all
  select 8, 'cover_visibility', null, null, null, null, null, null,
         'the visibility changed after the thumbnail was added; add the thumbnail again (T8)'
    from c where c.thumbnail_path is not null
             and (c.thumbnail_path like 'course-thumbnails/%') <> (c.visibility = 'public')
  union all
  select 9, 'preview_not_public', l.module_id, l.id, l.title, null, l.module_position, l.position,
         'remove the previews or make the course public (L3)'
    from l, c where c.visibility <> 'public' and l.is_preview
  union all
  -- 0018 (N2): every referenced file must exist in Storage.
  select 10, 'video_file_missing', l.module_id, l.id, l.title, null, l.module_position, l.position,
         format('the video of the lesson "%s" is missing; upload it again', l.title)
    from l where l.video_path is not null and not private.storage_object_exists('course-video', l.video_path)
  union all
  select 11, 'file_missing', l.module_id, l.id, l.title, r.file_name, l.module_position, l.position,
         format('the file "%s" is missing; remove it or upload it again', r.file_name)
    from public.lesson_resources r left join l on l.id = r.lesson_id
   where r.course_id = p_course and not private.storage_object_exists('course-files', r.storage_path)
  union all
  select 12, 'cover_file_missing', null, null, null, null, null, null,
         'the course thumbnail is missing; add it again or remove it'
    from c where c.thumbnail_path is not null
             and not private.storage_object_exists(split_part(c.thumbnail_path, '/', 1),
                                                   substr(c.thumbnail_path, strpos(c.thumbnail_path, '/') + 1))
  union all
  -- 0019 (D39 #1-3): in a public course every video lesson shows the YouTube video of its master
  -- submission, which passed gate 1 and gate 2; no public video lesson uses stored video.
  select 13, case when l.video_path is not null then 'video_needs_review' else 'video_not_approved' end,
         l.module_id, l.id, l.title, null, l.module_position, l.position,
         case when l.video_path is not null
           then format('public courses show video through the AQS YouTube channel; submit the video of the lesson "%s" for AQS review (D39)', l.title)
           else format('the video of the lesson "%s" has not passed AQS review and publication verification (D39)', l.title) end
    from l, c
   where c.visibility = 'public' and l.type = 'video'
     and (l.video_path is not null
          or (l.youtube_id is not null
              and not exists (select 1 from public.video_submissions s
                               where s.lesson_id = l.id and s.is_master and s.status = 'published'
                                 and s.youtube_id = l.youtube_id)))
  union all
  -- 0019 (D39 #7, P22): in an organisation-only course every stored video has a timed caption track,
  -- confirmed after its latest upload by an Organization Admin who is not the requester.
  select 14, x.cause, l.module_id, l.id, l.title, null, l.module_position, l.position,
         case x.cause
           when 'captions_missing' then format('the video of the lesson "%s" needs a timed caption file (D39)', l.title)
           when 'captions_unconfirmed' then format('the captions of the lesson "%s" must be confirmed by an Organization Admin after the latest upload (D39)', l.title)
           else format('you confirmed the captions of the lesson "%s"; another Organization Admin must confirm them before you request publication (P22)', l.title) end
    from c
    cross join l
    left join public.lesson_caption_tracks t on t.lesson_id = l.id
    cross join lateral (select case
      when t.lesson_id is null then 'captions_missing'
      when t.confirmed_by is null or t.confirmed_video_path is distinct from l.video_path
           or t.confirmed_caption_path is distinct from t.caption_path then 'captions_unconfirmed'
      when t.confirmed_by = p_requester then 'captions_self' end as cause) x
   where c.visibility <> 'public' and l.video_path is not null and x.cause is not null
  union all
  -- 0043: a reading gives the learner something to read or open. Marks, spaces and invisible characters
  -- are not text; a file counts when learners may open it (L7(a)). A file that is gone is rule 11.
  select 15, 'reading_empty', l.module_id, l.id, l.title, null, l.module_position, l.position,
         format('the reading lesson "%s" needs text, or a file that learners can download', l.title)
    from l
   where l.type = 'reading'
     and regexp_replace(l.body, '[\u00A0\u200B-\u200F\u2060\uFEFF]', '', 'g') !~ '[^[:space:][:punct:]]'
     and not exists (select 1 from public.lesson_resources r where r.lesson_id = l.id and r.downloadable);
$$;
comment on function private.course_publication_problems(uuid, uuid) is
  '0042, 0043: every unmet publication rule of a course, for the person who would propose it. The only copy of the rules: request_course_publication refuses with the first, course_publication_checklist returns all.';
