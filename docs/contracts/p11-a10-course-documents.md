# Contract p11-a10: course-level documents

Plan tasks: A10 (P11 gap: documents for the whole course, not one lesson)
Status: backend ready to merge into `integration` in pull request #61 (5 December 2026, Owen's instruction to integrate the approved backend); Owen merges it. Not yet applied on staging. Franco records his agreement, or any change he needs, in his pull request (A-13).
Migration number reserved: 0030 (`supabase/migrations/20261201130000_0030_course_documents.sql`), after 0029.

A course document is a `lesson_resources` row with `lesson_id` null. The rules for who may see and open a
file are the existing ones (0007, 0010, 0027), unchanged.

## Function: public.begin_course_resource_upload(p_course uuid, p_file_name text, p_content_type text, p_size_bytes bigint)

Who may call:
- course staff of a course that is an editable draft (`private.lock_course_for_edit`);
- everyone else gets the same generic refusal: unknown course, not staff, another organisation, a
  suspended organisation, a published or archived course, or a course waiting for approval.

Returns: `text`, the storage path to upload to, `{course id}/{new id}/{file name}`, in bucket
`course-files`.

Errors (`invalid`, 22023):
- "AQS: the file name must be 1 to 255 characters without slashes"
- "AQS: this type of file cannot be added to a course" (the same types as lesson files)
- "AQS: files can be at most 100 MB"
- "AQS: too many files are uploading for this course; wait for them to finish, then try again" (at most
  50 pending lesson and course files together; pending course files older than 24 hours are cleared)

`forbidden` (42501): the generic refusal above.

How the frontend tells the errors apart: every validation error shares the code 22023, so match the
exact message text, after the "AQS: " prefix. The upload-limit message above is fixed text and is the
only one that starts with "too many files are uploading". The same message, with the same code, also
comes from `begin_resource_upload` (lesson files), because both kinds share one limit. Treat it as "try
again later", not as a problem with the file.

pgTAP contract check: `089_course_documents` tests 1–17; the shared limit in `088_multi_document_upload`
("the 51st is refused") and `091_course_documents_isolation`.

## Function: public.finish_course_resource_upload(p_course uuid, p_path text, p_downloadable boolean)

Who may call: as above.

Returns: `uuid`, the new document id (the id in the path).

Errors (`invalid`, 22023):
- "AQS: this upload was not started or was cancelled; upload the file again" (also when a lesson file's
  path is used here)
- "AQS: the file did not arrive; upload it again"
- "AQS: files can be at most 100 MB" (the stored size is checked again)

`p_downloadable` null means not downloadable (L7a).

pgTAP contract check: `089_course_documents` tests 3–8.

## Existing functions used unchanged

| Function | Purpose |
| --- | --- |
| `public.cancel_pending_upload(p_path text)` (0018) | After a failed upload; works for any kind |
| `public.update_lesson_resource(uuid, text, boolean)` (0010) | Rename; allow or stop downloads. Keyed on the course, so course documents work (089 #26) |
| `public.delete_lesson_resource(uuid)` (0010) | Remove (089 #27) |
| `public.media_access('resource', uuid)` (0010), through the `media-url` Edge Function | Open or download. Learners only for downloadable files; staff for any (089 #19, #30, #31) |

## Table columns the frontend reads directly

`lesson_resources`: `id, file_name, content_type, size_bytes, downloadable` (learners);
`storage_path` as well (staff panel only).

Filter: `course_id = <course>` and `lesson_id is null`. The row rules decide who sees rows:
- staff and the organisation's admins;
- enrolled learners of a published or archived course.

Nobody else sees any row (089 #18, #20, #21, #28, #29, #32).

## Edge Function: media-url (unchanged)

Request: `{ kind: 'resource', id, download? }`. Response: `{ url, expiresAt }` (a 15-minute signed link).
Caller check: the signed-in caller's session; the database decides through `media_access`.

## Screens that use it

- Course editor, Details tab: "Course documents" card (staff; add only while the course is an editable
  draft).
- Course page `/courses/:courseId`: "Course documents" list for enrolled learners (downloadable files
  only).

Frontend reference: `handover/fe-a10-course-documents-ui` (no database files), built on the stack now in `integration`.

## Evidence

- Sandbox (PostgreSQL 16, 5 December 2026, pull request #61): 089, 088 and 091 pass inside the full
  database suite of 1,894 tests in 37 files; rollback check 17/17 (0014–0031) passes. Direct Storage access by a learner is refused (probe on the Storage shim).
- Staging: not yet. Real Storage, the `media-url` link and the browser flows are P9/P11 checks.
