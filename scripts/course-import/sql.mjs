// SQL for the course import, shared by the sandbox test and the staging runner so both run exactly the same code.
// The import calls only the platform's own authoring functions (create_course, update_course_details,
// add_course_module, add_lesson, set_lesson_body, set_quiz_settings, add_quiz_question, add_quiz_option,
// set_question_explanation) as an authenticated Platform Admin, so every database rule and RLS check applies.
// It only ever creates new draft courses. It never updates, archives or deletes an existing record, and it stops
// before writing anything if a course with the same slug already exists.
import { createHash } from 'node:crypto'

const TAG = /\$(imp|data)\$/

/** The JSON the import reads for one or more courses (plan.course objects). */
export function payload(courses) {
  const json = JSON.stringify(courses)
  if (TAG.test(json)) throw new Error('course text contains a SQL quote tag')
  return json
}

export const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex')

/**
 * One DO block that imports the given courses. With sourceSql, the payload text is read from that SQL expression
 * (the staging runner decrypts it into a temporary table) instead of being written inline. With expectedSha, the block first checks that the payload text it
 * received has that SHA-256, so what runs is exactly what was reviewed.
 */
export function importBlock(courses, { expectedSha, sourceSql, access } = {}) {
  // access: { orgSql, visibility, enrollmentPolicy } — the owner organisation and access settings. They override the
  // payload's own settings, so the reviewed course content (and its SHA-256) stays the same. Without it the payload
  // settings are used and the courses are platform-owned.
  const orgSql = access?.orgSql ?? 'null'
  const visSql = access?.visibility ? `'${access.visibility}'` : `c->>'visibility'`
  const polSql = access?.enrollmentPolicy ? `'${access.enrollmentPolicy}'` : `c->>'enrollmentPolicy'`
  const json = sourceSql ? null : payload(courses)
  const check = expectedSha
    ? `  if encode(extensions.digest(convert_to(v_text, 'UTF8'), 'sha256'), 'hex') <> '${expectedSha}' then
    raise exception 'AQS import: payload hash mismatch';
  end if;\n`
    : ''
  return `do $imp$
declare
  v_text text := ${sourceSql ?? `$data$${json}$data$`};
  v_plan jsonb := v_text::jsonb;
  v_org uuid := ${orgSql};
  c jsonb; m jsonb; l jsonb; q jsonb; o jsonb;
  v_course uuid; v_module uuid; v_lesson uuid; v_quiz uuid; v_question uuid; k int;
begin
${check}  if (v_org is null and not authz.is_platform_admin())
     or (v_org is not null and not authz.has_org_role(v_org, array['instructor', 'org_admin']::public.org_role[])) then
    raise exception 'AQS import: must run as an active Platform Admin (platform courses) or an instructor or admin of the owner organisation';
  end if;
  if exists (select 1 from public.courses x join jsonb_array_elements(v_plan) e on x.org_id is not distinct from v_org and x.slug = (e->>'slug')::extensions.citext) then
    raise exception 'AQS import: a course with one of these slugs already exists; nothing was written';
  end if;
  for c in select * from jsonb_array_elements(v_plan) loop
    v_course := public.create_course(v_org, c->>'title', c->>'slug');
    perform public.update_course_details(v_course, c->>'title', c->>'summary',
      (${visSql})::public.course_visibility, (${polSql})::public.enrollment_policy);
    for m in select * from jsonb_array_elements(c->'modules') loop
      v_module := public.add_course_module(v_course, m->>'title');
      for l in select * from jsonb_array_elements(m->'lessons') loop
        v_lesson := public.add_lesson(v_module, l->>'title', (l->>'type')::public.lesson_type);
        if l->>'type' = 'reading' then
          perform public.set_lesson_body(v_lesson, l->>'body');
        else
          v_quiz := public.set_quiz_settings(v_lesson, (l->>'passMark')::int, (l->>'maxAttempts')::int,
            (l->>'allowRetakeAfterPass')::boolean, (l->>'revealPolicy')::public.quiz_reveal_policy);
          for q in select * from jsonb_array_elements(l->'questions') loop
            v_question := public.add_quiz_question(v_quiz, q->>'prompt', 'single');
            k := 0;
            for o in select * from jsonb_array_elements(q->'options') loop
              perform public.add_quiz_option(v_question, o #>> '{}', k = (q->>'correct')::int);
              k := k + 1;
            end loop;
            if coalesce(q->>'explanation', '') <> '' then
              perform public.set_question_explanation(v_question, q->>'explanation');
            end if;
          end loop;
        end if;
      end loop;
    end loop;
  end loop;
end
$imp$;`
}

/** Totals for the given courses, used for post-import checks. */
export function courseTotals(courses) {
  const t = { courses: courses.length, modules: 0, lessons: 0, reading: 0, quizzes: 0, questions: 0, options: 0, explained: 0 }
  for (const c of courses)
    for (const m of c.modules) {
      t.modules++
      for (const l of m.lessons) {
        t.lessons++
        if (l.type === 'reading') t.reading++
        else {
          t.quizzes++
          t.questions += l.questions.length
          t.options += l.questions.reduce((n, q) => n + q.options.length, 0)
          t.explained += l.questions.filter((q) => q.explanation).length
        }
      }
    }
  return t
}

const lit = (s) => `'${String(s).replace(/'/g, "''")}'`

/** SQL that returns one row per imported course with its counts, found by slug (read-only). */
export function verifyQuery(courses, { orgSql = 'null' } = {}) {
  const slugs = courses.map((c) => lit(c.slug)).join(', ')
  return `select c.slug::text, c.status::text, c.org_id::text, c.visibility::text, c.enrollment_policy::text, c.owner_type::text,
  (select count(*) from public.course_modules m where m.course_id = c.id)::int as modules,
  (select count(*) from public.lessons l where l.course_id = c.id)::int as lessons,
  (select count(*) from public.lesson_contents lc where lc.course_id = c.id and length(lc.body) > 0)::int as lesson_texts,
  (select count(*) from public.quizzes q where q.course_id = c.id)::int as quizzes,
  (select count(*) from public.quiz_questions q where q.course_id = c.id)::int as questions,
  (select count(*) from public.quiz_options o where o.course_id = c.id)::int as options,
  (select count(*) from public.quiz_option_keys k where k.course_id = c.id and k.is_correct)::int as correct_keys,
  (select count(*) from public.quiz_question_explanations e where e.course_id = c.id)::int as explanations
from public.courses c where c.org_id is not distinct from ${orgSql} and c.slug::text in (${slugs}) order by c.slug;`
}

/** Public tables on staging (15 December 2026). ":c" marks tables with a course_id column. */
export const PUBLIC_TABLES = 'certificate_templates,certificates:c,course_modules:c,course_staff:c,courses,enrollments:c,invitations,lesson_caption_tracks:c,lesson_contents:c,lesson_progress:c,lesson_resources:c,lessons:c,membership_roles,organization_memberships,organizations,platform_admins,profiles,quiz_attempt_answers,quiz_attempts:c,quiz_option_keys:c,quiz_options:c,quiz_question_explanations:c,quiz_questions:c,quizzes:c,video_submissions:c'
  .split(',')
  .map((t) => ({ name: t.replace(':c', ''), byCourse: t.endsWith(':c') }))

/**
 * Read-only fingerprint of every public table: row count and MD5 of all rows, leaving out rows that belong to the
 * imported courses (found by slug). Run before and after the import: every line must be identical, which proves
 * no existing record (course, enrolment, progress, attempt, certificate, profile...) was changed or removed.
 */
export function fingerprintQuery(courses, { importedIdsSql, orgSql = 'null' } = {}) {
  const slugs = courses.map((c) => lit(c.slug)).join(', ')
  const imported = importedIdsSql ?? `(select id from public.courses where org_id is not distinct from ${orgSql} and slug::text in (${slugs}))`
  return PUBLIC_TABLES.map(({ name, byCourse }) => {
    const where = name === 'courses' ? `where t.id not in ${imported}` : byCourse ? `where t.course_id not in ${imported}` : ''
    return `select '${name}' as table_name, count(*)::int as rows, coalesce(md5(string_agg(t::text, '|' order by t::text)), 'empty') as md5 from public.${name} t ${where}`
  }).join('\nunion all ') + '\norder by 1;'
}
