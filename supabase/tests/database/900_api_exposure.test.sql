-- STATUS (27 October 2026): promoted from the review drafts to the test suite on branch
-- feature/first-release. "DRAFT" wording below refers to its review history.
-- DRAFT COPY for draft migrations 0006 + 0007 + 0008 (cumulative): adds the P15 lookup,
-- the 0007 course objects and the 0008 enrolment tables, helper and functions to the
-- approved lists. Replaces supabase/tests/database/900_api_exposure.test.sql only when
-- 0008 is approved.
-- =============================================================================
-- Database-wide exposure allowlist. Run with: npx supabase test db
--
-- This file states EXACTLY what the client roles (anon, authenticated) can reach
-- across the application schemas, and which functions run with raised rights.
-- Every migration that intentionally exposes something new must update these
-- lists in the same pull request, so any unplanned exposure fails here.
-- Per-migration test files check their own objects; this file checks the whole.
--
-- Last updated for: migration 0004 (lists kept current through 0035).
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;

select plan(10);

-- 1. Table-level privileges for client roles in public ---------------------------
select set_eq(
  $$ select c.relname::text, r.rol, p.priv
       from pg_class c
       cross join (values ('anon'), ('authenticated')) r(rol)
       cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(priv)
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'f', 'p')
        and has_table_privilege(r.rol, c.oid, p.priv)
        and not exists (
              select 1
                from pg_depend d
                join pg_extension e on e.oid = d.refobjid
               where d.classid = 'pg_class'::regclass
                 and d.objid = c.oid
                 and d.deptype = 'e'
            ) $$,
  $$ values ('profiles', 'authenticated', 'SELECT'),
            ('organizations', 'authenticated', 'SELECT'),
            ('organization_memberships', 'authenticated', 'SELECT'),
            ('membership_roles', 'authenticated', 'SELECT'),
            ('course_staff', 'authenticated', 'SELECT'),
            ('course_modules', 'authenticated', 'SELECT'),
            ('lessons', 'authenticated', 'SELECT'),
            ('lesson_contents', 'authenticated', 'SELECT'),
            ('lesson_resources', 'authenticated', 'SELECT'),
            ('course_instructor_names', 'authenticated', 'SELECT'),
            ('course_instructor_names', 'anon', 'SELECT'),
            ('enrollments', 'authenticated', 'SELECT'),
            ('lesson_progress', 'authenticated', 'SELECT'),
            ('quizzes', 'authenticated', 'SELECT'),
            ('quiz_questions', 'authenticated', 'SELECT'),
            ('quiz_options', 'authenticated', 'SELECT'),
            ('quiz_option_keys', 'authenticated', 'SELECT'),
            ('quiz_question_explanations', 'authenticated', 'SELECT'),
            ('quiz_attempts', 'authenticated', 'SELECT'),
            ('quiz_attempt_answers', 'authenticated', 'SELECT') $$,
  'table-level client privileges in public are exactly the approved read grants');

-- 2. Column-level privileges for client roles in public --------------------------
select set_eq(
  $$ select c.relname::text, a.attname::text, x.grantee::regrole::text, x.privilege_type
       from pg_attribute a
       join pg_class c on c.oid = a.attrelid
       cross join lateral aclexplode(a.attacl) x
      where c.relnamespace = 'public'::regnamespace
        and x.grantee in ('anon'::regrole, 'authenticated'::regrole) $$,
  $$ values ('profiles', 'full_name', 'authenticated', 'UPDATE'),
            ('platform_admins', 'user_id', 'authenticated', 'SELECT'),
            ('platform_admins', 'granted_at', 'authenticated', 'SELECT'),
            ('invitations', 'id', 'authenticated', 'SELECT'),
            ('invitations', 'org_id', 'authenticated', 'SELECT'),
            ('invitations', 'email', 'authenticated', 'SELECT'),
            ('invitations', 'role', 'authenticated', 'SELECT'),
            ('invitations', 'status', 'authenticated', 'SELECT'),
            ('invitations', 'invited_by', 'authenticated', 'SELECT'),
            ('invitations', 'created_at', 'authenticated', 'SELECT'),
            ('invitations', 'expires_at', 'authenticated', 'SELECT'),
            ('invitations', 'accepted_by', 'authenticated', 'SELECT'),
            ('invitations', 'accepted_at', 'authenticated', 'SELECT'),
            ('invitations', 'revoked_by', 'authenticated', 'SELECT'),
            ('invitations', 'revoked_at', 'authenticated', 'SELECT'),
            ('courses', 'id', 'anon', 'SELECT'),
            ('courses', 'owner_type', 'anon', 'SELECT'),
            ('courses', 'org_id', 'anon', 'SELECT'),
            ('courses', 'title', 'anon', 'SELECT'),
            ('courses', 'slug', 'anon', 'SELECT'),
            ('courses', 'summary', 'anon', 'SELECT'),
            ('courses', 'thumbnail_path', 'anon', 'SELECT'),
            ('courses', 'status', 'anon', 'SELECT'),
            ('courses', 'visibility', 'anon', 'SELECT'),
            ('courses', 'enrollment_policy', 'anon', 'SELECT'),
            ('courses', 'published_at', 'anon', 'SELECT'),
            ('courses', 'tagline', 'anon', 'SELECT'),  -- 0039 (Phase 3 course presentation)
            ('courses', 'category', 'anon', 'SELECT'),  -- 0046
            ('courses', 'level', 'anon', 'SELECT'),  -- 0046
            ('courses', 'duration_minutes', 'anon', 'SELECT'),  -- 0046
            ('courses', 'outcomes', 'anon', 'SELECT'),  -- 0046
            ('courses', 'id', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'owner_type', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'org_id', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'title', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'slug', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'summary', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'thumbnail_path', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'status', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'visibility', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'enrollment_policy', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'org_is_active', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'created_at', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'updated_at', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'publication_requested_at', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'published_at', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'archived_at', 'authenticated', 'SELECT'),  -- 0014 (Q-07-12)
            ('courses', 'tagline', 'authenticated', 'SELECT'),  -- 0039 (Phase 3 course presentation)
            ('courses', 'category', 'authenticated', 'SELECT'),  -- 0046
            ('courses', 'level', 'authenticated', 'SELECT'),  -- 0046
            ('courses', 'duration_minutes', 'authenticated', 'SELECT'),  -- 0046
            ('courses', 'outcomes', 'authenticated', 'SELECT'),  -- 0046
            ('course_modules', 'id', 'anon', 'SELECT'),
            ('course_modules', 'course_id', 'anon', 'SELECT'),
            ('course_modules', 'position', 'anon', 'SELECT'),
            ('course_modules', 'title', 'anon', 'SELECT'),
            ('lessons', 'id', 'anon', 'SELECT'),
            ('lessons', 'course_id', 'anon', 'SELECT'),
            ('lessons', 'module_id', 'anon', 'SELECT'),
            ('lessons', 'position', 'anon', 'SELECT'),
            ('lessons', 'title', 'anon', 'SELECT'),
            ('lessons', 'type', 'anon', 'SELECT'),
            ('lessons', 'is_preview', 'anon', 'SELECT'),
            ('lesson_contents', 'lesson_id', 'anon', 'SELECT'),
            ('lesson_contents', 'course_id', 'anon', 'SELECT'),
            ('lesson_contents', 'body', 'anon', 'SELECT') $$,
  'column-level client privileges in public are exactly the approved ones (token_hash is never granted)');

-- 3. Nothing in private or authz tables is reachable by client roles -------------
select is_empty(
  $$ select c.oid::regclass::text, r.rol
       from pg_class c cross join (values ('anon'), ('authenticated')) r(rol)
      where c.relnamespace in ('private'::regnamespace, 'authz'::regnamespace) and c.relkind in ('r', 'v', 'm', 'p', 'S')
        and (has_table_privilege(r.rol, c.oid, 'SELECT') or has_table_privilege(r.rol, c.oid, 'INSERT')
             or has_table_privilege(r.rol, c.oid, 'UPDATE') or has_table_privilege(r.rol, c.oid, 'DELETE')) $$,
  'no table in private or authz is readable or writable by client roles');

-- 4. Client roles have no sequence privileges in public ----------------------------
select is_empty(
  $$ select c.relname from pg_class c cross join (values ('anon'), ('authenticated')) r(rol)
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
        and (has_sequence_privilege(r.rol, c.oid, 'USAGE') or has_sequence_privilege(r.rol, c.oid, 'SELECT')
             or has_sequence_privilege(r.rol, c.oid, 'UPDATE')) $$,
  'client roles have no sequence privileges in public');

-- 5. anon can execute no application function ------------------------------------
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
      where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace, 'authz'::regnamespace)
        and has_function_privilege('anon', p.oid, 'EXECUTE')
        and not exists (
              select 1
                from pg_depend d
                join pg_extension e on e.oid = d.refobjid
               where d.classid = 'pg_proc'::regclass
                 and d.objid = p.oid
                 and d.deptype = 'e'
            ) $$,
  'anon can execute no function in public, private or authz');

-- 6. Exactly these functions are executable by authenticated ---------------------
select set_eq(
  $$ select n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')'
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private', 'authz')
        and has_function_privilege('authenticated', p.oid, 'EXECUTE')
        and not exists (
              select 1
                from pg_depend d
                join pg_extension e on e.oid = d.refobjid
               where d.classid = 'pg_proc'::regclass
                 and d.objid = p.oid
                 and d.deptype = 'e'
            ) $$,
  $$ values ('public.create_organization(text, text)'),
            ('public.set_organization_status(uuid, organization_status)'),
            ('public.rename_organization(uuid, text)'),  -- 0048
            ('public.grant_org_role(uuid, uuid, org_role)'),
            ('public.revoke_org_role(uuid, uuid, org_role)'),
            ('public.set_membership_status(uuid, uuid, membership_status)'),
            ('public.create_invitation(uuid, text, org_role, bytea)'),
            ('public.revoke_invitation(uuid)'),
            ('public.preview_invitation(text)'),
            ('public.accept_invitation(text)'),
            ('public.platform_find_invitations(text, text, uuid, text, uuid)'),
            ('public.organization_members(uuid)'),
            ('public.organization_suspended_members(uuid)'),
            ('authz.platform_admin_sees_membership(uuid)'),
            ('public.create_course(uuid, text, text)'),
            ('public.update_course_details(uuid, text, text, course_visibility, enrollment_policy)'),
            ('public.add_course_staff(uuid, uuid)'),
            ('public.remove_course_staff(uuid, uuid)'),
            ('public.add_course_module(uuid, text)'),
            ('public.rename_course_module(uuid, text)'),
            ('public.delete_course_module(uuid)'),
            ('public.reorder_course_modules(uuid, uuid[])'),
            ('public.add_lesson(uuid, text, lesson_type)'),
            ('public.rename_lesson(uuid, text, text)'),  -- 0053
            ('public.delete_lesson(uuid)'),
            ('public.reorder_lessons(uuid, uuid[])'),
            ('public.move_lesson(uuid, uuid)'),  -- 0051
            ('public.set_lesson_body(uuid, text, text)'),  -- 0053
            ('public.add_lesson_resource(uuid, text, text, bigint, boolean)'),
            ('public.update_lesson_resource(uuid, text, boolean)'),
            ('public.delete_lesson_resource(uuid)'),
            ('public.request_lesson_preview(uuid)'),
            ('public.remove_lesson_preview(uuid)'),
            ('public.approve_lesson_preview(uuid)'),
            ('public.request_course_publication(uuid)'),
            ('public.course_publication_checklist(uuid)'),
            ('public.withdraw_course_publication_request(uuid)'),
            ('public.decline_course_publication(uuid, text)'),
            ('public.approve_course_publication(uuid)'),
            ('public.archive_course(uuid, text)'),
            ('authz.is_course_staff(uuid)'),
            ('authz.is_course_org_admin(uuid)'),
            ('authz.can_view_course(uuid)'),
            ('authz.can_view_course_content(uuid)'),
            ('public.enrol_in_course(uuid)'),
            ('public.assign_course(uuid, uuid, timestamp with time zone)'),
            ('public.complete_lesson(uuid)'),
            ('public.course_learners(uuid)'),
            ('public.course_people(uuid[])'),  -- 0014 (Q-07-12)
            ('public.course_last_decline(uuid)'),  -- 0047
            ('public.course_tasks(uuid)'),  -- 0053
            ('public.my_enrolled_course_titles()'),  -- 0016 (D38 #10, Q-08-1)
            ('public.begin_lesson_video_upload(uuid, text, text, bigint)'),  -- 0018 (N1)
            ('public.finish_lesson_video_upload(uuid, text)'),  -- 0018 (N1)
            ('public.begin_course_thumbnail_upload(uuid, text)'),  -- 0018 (N1)
            ('public.finish_course_thumbnail_upload(uuid, text)'),  -- 0018 (N1)
            ('public.cancel_pending_upload(text)'),  -- 0018 (N1)
            ('authz.can_view_learner_record(uuid, uuid)'),
            ('public.set_quiz_settings(uuid, integer, integer, boolean, quiz_reveal_policy)'),
            ('public.add_quiz_question(uuid, text, quiz_question_type)'),
            ('public.update_quiz_question(uuid, text, quiz_question_type)'),
            ('public.delete_quiz_question(uuid)'),
            ('public.reorder_quiz_questions(uuid, uuid[])'),
            ('public.add_quiz_option(uuid, text, boolean)'),
            ('public.update_quiz_option(uuid, text, boolean)'),
            ('public.delete_quiz_option(uuid)'),
            ('public.set_question_explanation(uuid, text)'),
            ('public.submit_quiz_attempt(uuid, uuid[], text)'),
            ('public.my_quiz_status(uuid)'),
            ('public.quiz_review(uuid)'),
            ('public.quiz_results(uuid)'),
            ('authz.can_view_attempt_answers(uuid)'),
            ('public.propose_course_correction(correction_target, uuid, text, correction_reason, boolean, text)'),
            ('public.withdraw_course_correction(uuid)'),
            ('public.decide_course_correction(uuid, boolean, text)'),
            ('public.propose_correction_revert(uuid, text)'),
            ('public.course_corrections(uuid)'),
            ('public.clone_course(uuid, text, text)'),
            ('public.set_course_thumbnail(uuid, text)'),
            ('public.set_course_tagline(uuid, text)'),  -- 0039
            ('public.set_course_facts(uuid, text, text, integer, text[])'),  -- 0046
            ('public.set_published_course_access(uuid, boolean)'),  -- 0049
            ('public.clear_course_thumbnail(uuid)'),
            ('public.set_lesson_video_upload(uuid, text, text, bigint)'),
            ('public.clear_lesson_video(uuid)'),
            ('public.media_access(text, uuid)'),
            ('public.begin_video_submission(uuid, text, text, bigint, text, text)'),  -- 0019 (D39)
            ('public.begin_submission_captions(uuid)'),  -- 0019 (D39)
            ('public.finish_video_submission(uuid, jsonb, boolean)'),  -- 0019 (D39)
            ('public.withdraw_video_submission(uuid)'),  -- 0019 (D39)
            ('public.my_video_submissions(uuid)'),  -- 0019 (D39)
            ('public.video_review_queue(text)'),  -- 0019 (D39)
            ('public.video_submission_detail(uuid)'),  -- 0019 (D39)
            ('public.start_content_review(uuid)'),  -- 0019 (D39)
            ('public.decide_content_review(uuid, text, text)'),  -- 0019 (D39)
            ('public.attach_verified_youtube(uuid, text, jsonb)'),  -- 0019 (D39)
            ('public.reattach_master_youtube(uuid, text, jsonb, text)'),  -- 0019 (D39)
            ('public.begin_lesson_captions(uuid, text)'),  -- 0019 (D39)
            ('public.finish_lesson_captions(uuid)'),  -- 0019 (D39)
            ('public.confirm_lesson_captions(uuid, text)'),  -- 0019 (D39)
            ('public.lesson_caption_status(uuid)'),  -- 0019 (D39)
            ('public.lesson_spoken_language(uuid)'),  -- 0019 (D39)
            ('public.submission_media_access(text, uuid)'),  -- 0019 (D39)
            ('public.youtube_check_target(uuid)'),  -- 0035 (AQS-SEC-04), Platform Admin only (read by youtube-verify as the caller)
            ('public.organization_requests(text)'),  -- 0021 (WP3), Platform Admin only
            ('public.organization_request_detail(uuid)'),  -- 0021 (WP3), Platform Admin only
            ('public.start_organization_request_review(uuid)'),  -- 0021 (WP3), Platform Admin only
            ('public.decline_organization_request(uuid, text, text)'),  -- 0021 (WP3), replaced by 0025 (A4), Platform Admin only
            ('public.approve_organization_request(uuid, text, text, text)'),  -- 0021 (WP3), Platform Admin only
            ('public.organization_profile(uuid)'),  -- 0021 (WP3), own Org Admins and Platform Admins
            ('public.set_organization_profile(uuid, text, text, text, text, text)'),  -- 0021 (WP3), Platform Admin only
            ('public.organization_request_history(uuid)'),  -- 0025 (A5), Platform Admin only
            ('public.organization_request_documents(uuid)'),  -- 0025 (A5), Platform Admin only
            ('public.organization_request_document_access(uuid)'),  -- 0025 (A5), Platform Admin only (read by organisation-request as the caller)
            ('public.request_more_information(uuid, text)'),  -- 0025 (A5), Platform Admin only
            ('public.queue_invitation_email(uuid)'),  -- 0024 (review finding 5), the invitation's creator only
            ('public.invitation_email_status(uuid[])'),  -- 0024 (review finding 5), Org Admins and Platform Admins
            ('public.add_organization_domain(uuid, text)'),  -- 0022 (D40), Platform Admin only
            ('public.remove_organization_domain(uuid)'),  -- 0022 (D40), Platform Admin only
            ('public.disable_domain_admission(uuid)'),  -- 0022 (D40), Platform Admin only
            ('public.domain_verification_target(uuid)'),  -- 0022 (D40), Platform Admin only (read by domain-verify as the caller)
            ('public.organization_domains(uuid)'),  -- 0022 (D40), Platform Admins and that organisation's Org Admins
            ('public.set_domain_admission_paused(uuid, boolean)'),  -- 0022 (D40), that organisation's Org Admins and Platform Admins
            ('public.claim_domain_membership()'),  -- 0022 (D40), any signed-in person; eligibility checked inside
            ('public.org_learning_summary(uuid)'),  -- 0023 (P5, 7-1), own Org Admins only
            ('public.course_learning_summary(uuid[])'),  -- 0023 (P5, 7-1), course staff and own Org Admins
            ('public.begin_lesson_resource_upload(uuid, text, text, bigint)'),  -- 0027 (A10), course staff of an editable draft
            ('public.finish_lesson_resource_upload(uuid, text, boolean)'),  -- 0027 (A10), course staff of an editable draft
            ('public.begin_course_resource_upload(uuid, text, text, bigint)'),  -- 0030 (A10 course documents), course staff of an editable draft
            ('public.finish_course_resource_upload(uuid, text, boolean)'),  -- 0030 (A10 course documents), course staff of an editable draft
            ('public.certificate_templates(uuid)'),  -- 0026 (A11)
            ('public.create_certificate_template(uuid, text, text, text, numeric, numeric)'),  -- 0026 (A11)
            ('public.update_certificate_template(uuid, text, jsonb, text, numeric, numeric)'),  -- 0026 (A11)
            ('public.activate_certificate_template(uuid)'),  -- 0026 (A11)
            ('public.deactivate_certificate_template(uuid)'),  -- 0026 (A11)
            ('public.my_certificates()'),  -- 0026 (A11)
            ('public.my_organization_names()'),  -- 0053
            ('public.org_certificates(uuid)'),  -- 0026 (A11)
            ('public.certificate_file_access(text, uuid)'),  -- 0026 (A11)
            ('authz.can_upload_certificate_template(text)'),  -- 0026 (A11)
            ('authz.can_write_course_object(text, text, boolean)'),
            ('authz.can_read_course_object(text)'),
            ('public.platform_report(uuid, organization_status)'),
            ('authz.is_platform_admin()'),
            ('authz.has_org_role(uuid, org_role[])'),
            ('public.r2_upload_target(uuid)'),  -- 0032 (R2 and YouTube; checked in the function)
            ('public.r2_preview_target(uuid)'),  -- 0032 (R2 and YouTube; checked in the function)
            ('public.video_upload_status(uuid)'),  -- 0032 (R2 and YouTube; checked in the function)
            ('public.retry_youtube_upload(uuid)'),  -- 0032 (R2 and YouTube; checked in the function)
            ('public.youtube_connect_begin(bytea)'),  -- 0032 (R2 and YouTube; checked in the function)
            ('public.youtube_connection_status()'),  -- 0032 (R2 and YouTube; checked in the function)
            ('public.youtube_disconnect()'),  -- 0032 (R2 and YouTube; checked in the function)
            ('public.begin_r2_video_submission(uuid, text, text, bigint, text, text)'),  -- 0032 (R2 and YouTube; checked in the function)
            ('public.r2_selftest_allowed()'),  -- 0032 (R2 and YouTube; checked in the function)
            ('authz.is_org_member(uuid)') $$,
  'authenticated can execute exactly the approved RPCs and authorization helpers');

-- 7. Exactly these functions run with raised rights (SECURITY DEFINER) -----------
select set_eq(
  $$ select n.nspname || '.' || p.proname || '(' || oidvectortypes(p.proargtypes) || ')'
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private', 'authz') and p.prosecdef $$,
  $$ values ('private.handle_new_auth_user()'),
            ('private.sync_auth_user_email()'),
            ('authz.is_platform_admin()'),
            ('authz.has_org_role(uuid, org_role[])'),
            ('authz.is_org_member(uuid)'),
            ('public.create_organization(text, text)'),
            ('public.set_organization_status(uuid, organization_status)'),
            ('public.rename_organization(uuid, text)'),  -- 0048
            ('public.grant_org_role(uuid, uuid, org_role)'),
            ('public.revoke_org_role(uuid, uuid, org_role)'),
            ('public.set_membership_status(uuid, uuid, membership_status)'),
            ('public.create_invitation(uuid, text, org_role, bytea)'),
            ('public.revoke_invitation(uuid)'),
            ('public.preview_invitation(text)'),
            ('public.accept_invitation(text)'),
            ('public.platform_find_invitations(text, text, uuid, text, uuid)'),
            ('public.organization_members(uuid)'),
            ('public.organization_suspended_members(uuid)'),
            ('authz.platform_admin_sees_membership(uuid)'),
            ('public.create_course(uuid, text, text)'),
            ('public.update_course_details(uuid, text, text, course_visibility, enrollment_policy)'),
            ('public.add_course_staff(uuid, uuid)'),
            ('public.remove_course_staff(uuid, uuid)'),
            ('public.add_course_module(uuid, text)'),
            ('public.rename_course_module(uuid, text)'),
            ('public.delete_course_module(uuid)'),
            ('public.reorder_course_modules(uuid, uuid[])'),
            ('public.add_lesson(uuid, text, lesson_type)'),
            ('public.rename_lesson(uuid, text, text)'),  -- 0053
            ('public.delete_lesson(uuid)'),
            ('public.reorder_lessons(uuid, uuid[])'),
            ('public.move_lesson(uuid, uuid)'),  -- 0051
            ('public.set_lesson_body(uuid, text, text)'),  -- 0053
            ('public.add_lesson_resource(uuid, text, text, bigint, boolean)'),
            ('public.update_lesson_resource(uuid, text, boolean)'),
            ('public.delete_lesson_resource(uuid)'),
            ('public.request_lesson_preview(uuid)'),
            ('public.remove_lesson_preview(uuid)'),
            ('public.approve_lesson_preview(uuid)'),
            ('public.request_course_publication(uuid)'),
            ('public.course_publication_checklist(uuid)'),
            ('public.withdraw_course_publication_request(uuid)'),
            ('public.decline_course_publication(uuid, text)'),
            ('public.approve_course_publication(uuid)'),
            ('public.archive_course(uuid, text)'),
            ('authz.is_course_staff(uuid)'),
            ('authz.is_course_org_admin(uuid)'),
            ('authz.can_view_course(uuid)'),
            ('authz.can_view_course_content(uuid)'),
            ('public.enrol_in_course(uuid)'),
            ('public.assign_course(uuid, uuid, timestamp with time zone)'),
            ('public.complete_lesson(uuid)'),
            ('public.course_learners(uuid)'),
            ('public.course_people(uuid[])'),  -- 0014 (Q-07-12)
            ('public.course_last_decline(uuid)'),  -- 0047
            ('public.course_tasks(uuid)'),  -- 0053
            ('public.my_enrolled_course_titles()'),  -- 0016 (D38 #10, Q-08-1)
            ('public.begin_lesson_video_upload(uuid, text, text, bigint)'),  -- 0018 (N1)
            ('public.finish_lesson_video_upload(uuid, text)'),  -- 0018 (N1)
            ('public.begin_course_thumbnail_upload(uuid, text)'),  -- 0018 (N1)
            ('public.finish_course_thumbnail_upload(uuid, text)'),  -- 0018 (N1)
            ('public.cancel_pending_upload(text)'),  -- 0018 (N1)
            ('public.storage_cleanup_run_event(uuid, text, boolean, jsonb)'),  -- 0017, service_role only
            ('public.storage_cleanup_candidates(integer, integer)'),  -- 0017, service_role only
            ('public.storage_cleanup_check(uuid, text, text, integer, boolean)'),  -- 0017, service_role only
            ('public.storage_cleanup_result(uuid, text, text, boolean, text)'),  -- 0017, service_role only
            ('public.begin_video_submission(uuid, text, text, bigint, text, text)'),  -- 0019 (D39)
            ('public.begin_submission_captions(uuid)'),  -- 0019 (D39)
            ('public.finish_video_submission(uuid, jsonb, boolean)'),  -- 0019 (D39)
            ('public.withdraw_video_submission(uuid)'),  -- 0019 (D39)
            ('public.my_video_submissions(uuid)'),  -- 0019 (D39)
            ('public.video_review_queue(text)'),  -- 0019 (D39)
            ('public.video_submission_detail(uuid)'),  -- 0019 (D39)
            ('public.start_content_review(uuid)'),  -- 0019 (D39)
            ('public.decide_content_review(uuid, text, text)'),  -- 0019 (D39)
            ('public.attach_verified_youtube(uuid, text, jsonb)'),  -- 0019 (D39)
            ('public.reattach_master_youtube(uuid, text, jsonb, text)'),  -- 0019 (D39)
            ('public.begin_lesson_captions(uuid, text)'),  -- 0019 (D39)
            ('public.finish_lesson_captions(uuid)'),  -- 0019 (D39)
            ('public.confirm_lesson_captions(uuid, text)'),  -- 0019 (D39)
            ('public.lesson_caption_status(uuid)'),  -- 0019 (D39)
            ('public.lesson_spoken_language(uuid)'),  -- 0019 (D39)
            ('public.submission_media_access(text, uuid)'),  -- 0019 (D39)
            ('public.record_youtube_check(uuid, uuid, text, text, jsonb)'),  -- 0035 (AQS-SEC-04), service_role only (youtube-verify)
            ('public.youtube_check_target(uuid)'),  -- 0035 (AQS-SEC-04)
            ('public.submit_organization_request(jsonb, text)'),  -- 0021 (WP3), service_role only (organisation-request)
            ('public.organization_requests(text)'),  -- 0021 (WP3)
            ('public.organization_request_detail(uuid)'),  -- 0021 (WP3)
            ('public.start_organization_request_review(uuid)'),  -- 0021 (WP3)
            ('public.decline_organization_request(uuid, text, text)'),  -- 0021 (WP3), replaced by 0025 (A4)
            ('public.approve_organization_request(uuid, text, text, text)'),  -- 0021 (WP3)
            ('public.organization_profile(uuid)'),  -- 0021 (WP3)
            ('public.set_organization_profile(uuid, text, text, text, text, text)'),  -- 0021 (WP3)
            ('public.submit_organization_request_with_documents(jsonb, text, jsonb)'),  -- 0025 (A5), service_role only (organisation-request)
            ('public.confirm_organization_request_documents(uuid, uuid[])'),  -- 0025 (A5), service_role only (organisation-request)
            ('public.record_organization_request_attempt(text)'),  -- 0025 (P10 L1), service_role only (organisation-request)
            ('public.organization_request_history(uuid)'),  -- 0025 (A5)
            ('public.organization_request_documents(uuid)'),  -- 0025 (A5)
            ('public.organization_request_document_access(uuid)'),  -- 0025 (A5)
            ('public.request_more_information(uuid, text)'),  -- 0025 (A5)
            ('public.add_organization_domain(uuid, text)'),  -- 0022 (D40)
            ('public.remove_organization_domain(uuid)'),  -- 0022 (D40)
            ('public.disable_domain_admission(uuid)'),  -- 0022 (D40)
            ('public.domain_verification_target(uuid)'),  -- 0022 (D40)
            ('public.record_domain_verification(uuid, uuid, text, boolean, jsonb)'),  -- 0022 (D40), service_role only (domain-verify)
            ('public.organization_domains(uuid)'),  -- 0022 (D40)
            ('public.set_domain_admission_paused(uuid, boolean)'),  -- 0022 (D40)
            ('public.claim_domain_membership()'),  -- 0022 (D40)
            ('public.org_learning_summary(uuid)'),  -- 0023 (P5, 7-1)
            ('public.course_learning_summary(uuid[])'),  -- 0023 (P5, 7-1)
            ('public.begin_lesson_resource_upload(uuid, text, text, bigint)'),  -- 0027 (A10)
            ('public.finish_lesson_resource_upload(uuid, text, boolean)'),  -- 0027 (A10)
            ('public.begin_course_resource_upload(uuid, text, text, bigint)'),  -- 0030 (A10)
            ('public.finish_course_resource_upload(uuid, text, boolean)'),  -- 0030 (A10)
            ('public.certificate_templates(uuid)'),  -- 0026 (A11)
            ('public.create_certificate_template(uuid, text, text, text, numeric, numeric)'),  -- 0026 (A11)
            ('public.update_certificate_template(uuid, text, jsonb, text, numeric, numeric)'),  -- 0026 (A11)
            ('public.activate_certificate_template(uuid)'),  -- 0026 (A11)
            ('public.deactivate_certificate_template(uuid)'),  -- 0026 (A11)
            ('public.my_certificates()'),  -- 0026 (A11)
            ('public.my_organization_names()'),  -- 0053
            ('public.org_certificates(uuid)'),  -- 0026 (A11)
            ('public.certificate_file_access(text, uuid)'),  -- 0026 (A11)
            ('authz.can_upload_certificate_template(text)'),  -- 0026 (A11)
            ('public.claim_certificates(integer)'),  -- 0026 (A11), service_role only
            ('public.record_certificate_result(uuid, boolean, text)'),  -- 0026 (A11), service_role only
            ('public.verify_certificate(text)'),  -- 0026 (A11), service_role only
            ('public.retention_plan()'),  -- 0038 (OD-12), service_role only (retention-run)
            ('public.retention_apply(uuid[])'),  -- 0038 (OD-12), service_role only (retention-run)
            ('public.retention_record_dry_run()'),  -- 0038 (OD-12), service_role only (retention-run)
            ('public.retention_caller_ok(text)'),  -- 0038 (OD-12), service_role only (retention-run)
            ('private.enqueue_email(text, text, jsonb, text, uuid)'),  -- 0024 (email outbox contract), no client role
            ('public.email_claim_batch(integer)'),  -- 0024, service_role only (email-send)
            ('public.email_mark_accepted(uuid, text)'),  -- 0024, service_role only (email-send)
            ('public.email_mark_failed(uuid, text, boolean)'),  -- 0024, service_role only (email-send)
            ('public.email_release(uuid[])'),  -- 0024, service_role only (email-send)
            ('public.issue_invitation_token_for_email(uuid, bytea)'),  -- 0024, service_role only (email-send)
            ('public.email_record_event(text, text, text, timestamp with time zone, jsonb)'),  -- 0024, service_role only (email-webhook)
            ('public.email_reconcile_held_events(interval)'),  -- 0024 (review finding 1), service_role only (email-send)
            ('public.queue_invitation_email(uuid)'),  -- 0024 (review finding 5), the inviter only
            ('public.invitation_email_status(uuid[])'),  -- 0024 (review finding 5), Org Admins and Platform Admins
            ('authz.can_view_learner_record(uuid, uuid)'),
            ('public.set_quiz_settings(uuid, integer, integer, boolean, quiz_reveal_policy)'),
            ('public.add_quiz_question(uuid, text, quiz_question_type)'),
            ('public.update_quiz_question(uuid, text, quiz_question_type)'),
            ('public.delete_quiz_question(uuid)'),
            ('public.reorder_quiz_questions(uuid, uuid[])'),
            ('public.add_quiz_option(uuid, text, boolean)'),
            ('public.update_quiz_option(uuid, text, boolean)'),
            ('public.delete_quiz_option(uuid)'),
            ('public.set_question_explanation(uuid, text)'),
            ('public.submit_quiz_attempt(uuid, uuid[], text)'),
            ('public.my_quiz_status(uuid)'),
            ('public.quiz_review(uuid)'),
            ('public.quiz_results(uuid)'),
            ('authz.can_view_attempt_answers(uuid)'),
            ('public.propose_course_correction(correction_target, uuid, text, correction_reason, boolean, text)'),
            ('public.withdraw_course_correction(uuid)'),
            ('public.decide_course_correction(uuid, boolean, text)'),
            ('public.propose_correction_revert(uuid, text)'),
            ('public.course_corrections(uuid)'),
            ('public.clone_course(uuid, text, text)'),
            ('public.set_course_thumbnail(uuid, text)'),
            ('public.set_course_tagline(uuid, text)'),  -- 0039
            ('public.set_course_facts(uuid, text, text, integer, text[])'),  -- 0046
            ('public.set_published_course_access(uuid, boolean)'),  -- 0049
            ('public.clear_course_thumbnail(uuid)'),
            ('public.set_lesson_video_upload(uuid, text, text, bigint)'),
            ('public.set_lesson_youtube(uuid, text, boolean)'),
            ('public.clear_lesson_video(uuid)'),
            ('public.media_access(text, uuid)'),
            ('authz.can_write_course_object(text, text, boolean)'),
            ('authz.can_read_course_object(text)'),
            ('public.r2_upload_target(uuid)'),  -- 0032 (R2 and YouTube)
            ('public.r2_preview_target(uuid)'),  -- 0032 (R2 and YouTube)
            ('public.video_upload_status(uuid)'),  -- 0032 (R2 and YouTube)
            ('public.retry_youtube_upload(uuid)'),  -- 0032 (R2 and YouTube)
            ('public.youtube_connect_begin(bytea)'),  -- 0032 (R2 and YouTube)
            ('public.youtube_connection_status()'),  -- 0032 (R2 and YouTube)
            ('public.youtube_disconnect()'),  -- 0032 (R2 and YouTube)
            ('public.begin_r2_video_submission(uuid, text, text, bigint, text, text)'),  -- 0032 (R2 and YouTube)
            ('public.r2_selftest_allowed()'),  -- 0032 (R2 and YouTube)
            ('public.youtube_claim_job(text, integer)'),  -- 0032 (R2 and YouTube)
            ('public.youtube_save_progress(uuid, text, text, text, bigint, text)'),  -- 0032 (R2 and YouTube)
            ('public.youtube_record_ready(uuid, text, text, text, text, text, text)'),  -- 0032 (R2 and YouTube)
            ('public.youtube_record_failure(uuid, text, boolean, text, integer)'),  -- 0032 (R2 and YouTube)
            ('public.youtube_mark_r2_deleted(uuid)'),  -- 0032 (R2 and YouTube)
            ('public.r2_cleanup_batch(integer, integer, integer)'),  -- 0032 (R2 and YouTube)
            ('public.r2_mark_deleted(uuid)'),  -- 0032 (R2 and YouTube)
            ('public.youtube_connect_complete(bytea, text, text, text, text)'),  -- 0032 (R2 and YouTube)
            ('public.youtube_worker_connection()'),  -- 0032 (R2 and YouTube)
            ('public.youtube_connection_broken(text)'),  -- 0032 (R2 and YouTube)
            ('public.r2_mark_uploaded(uuid, bigint)'),  -- 0032 (R2 and YouTube)
            ('public.platform_report(uuid, organization_status)') $$,
  'the SECURITY DEFINER functions are exactly the approved list');

-- 8. Every SECURITY DEFINER function pins an empty search_path --------------------
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
      where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace, 'authz'::regnamespace)
        and p.prosecdef and not coalesce(p.proconfig @> array['search_path=""'], false) $$,
  'every SECURITY DEFINER function has a fixed empty search_path');

-- 9. Schema access ------------------------------------------------------------------
select ok(    has_schema_privilege('authenticated', 'authz', 'USAGE')
          and not has_schema_privilege('anon', 'authz', 'USAGE')
          and not has_schema_privilege('public', 'authz', 'USAGE')
          and not has_schema_privilege('authenticated', 'private', 'USAGE')
          and not has_schema_privilege('anon', 'private', 'USAGE'),
  'authz is usable only by authenticated; private by no client role');

-- 10. Every application table in public has RLS enabled ----------------------------
select is_empty(
  $$ select c.relname from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity $$,
  'every table in public has row level security enabled');

select * from finish();
rollback;
