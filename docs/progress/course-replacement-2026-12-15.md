# 14-course replacement — closure record (15 December 2026)

Owner brief: "Finalise the 14-Course Replacement and Close This Workstream" (approval of commit `3fd0127`, payload SHA-256 prefix `4b5b7cec`). Evidence labels follow CLAUDE.md. No course content is in this repository (it is public); the final packages are held privately.

## 1. Import (staging evidence)

| | Approved | On staging |
|---|---:|---:|
| Courses | 14 | 14 |
| Modules | 56 | 56 |
| Lessons | 339 | 339 |
| Lesson texts | 325 | 325 |
| Final quizzes (80% pass, 3 attempts, no retake after a pass) | 14 | 14 |
| Questions | 220 | 220 |
| Answer options | 880 | 880 |
| Correct-answer keys (one per question) | 220 | 220 |
| Explanations | 220 | 220 |

- Owner: ZZ Test Org B. Visibility `organization`, enrolment `assigned` (owner's B2B decision; see `docs/course-import/staging-import-runbook.md`, "Access"). Created by the owner's instructor account in that organisation.
- Content check: MD5 of all lesson texts, of all questions with options, correct answers and explanations, and of all titles and summaries match the approved payload exactly.
- Procedure: fingerprint before (25 public tables, identical to the checkpoint) → backup schema `aqs_backup_course_import` (25 tables, 159 rows, every copy identical, no API grants) → encrypted payload fetched at commit `e505072` (file MD5 matched) → one-transaction import with SHA-256 check → fetched copy deleted from `net._http_response` → fingerprint after: 25 of 25 tables identical (no existing record changed).
- Runner commit: `8055412` (adds the organisation target; payload unchanged).

## 2. Publication and verification

- Publication: all 14 requested by the instructor account and approved by a Platform Admin account (different accounts, P22 check passed). Both accounts are the owner's; the owner approved publication in writing.
- Staging learner test, run in one block that was rolled back (nothing kept; checked afterwards): synthetic learners in Org B and Org A.
  - Org B learner sees the 14 courses; reads no lesson text until assigned; cannot self-enrol.
  - The organisation admin assigns the course; assigning to an Org A learner is refused.
  - Assigned learner reads all 26 lesson texts of WHS-001 and 48 answer options; 0 answer keys, 0 explanations.
  - All 26 reading lessons completed; wrong attempt scores 0 and the answers stay hidden; correct attempt scores 100 and passes; retake refused; enrolment `completed`; certificate record created.
  - Org A learner: 0 courses, 0 lesson texts. Signed-out visitor: 0 courses. Public site: "No courses yet".
- Sandbox: `sandbox-test.mjs` 40/40, staging-SQL rehearsal 9/9. Repository: unit 11/11.
- Layout (mocked API with the real course text, not committed): WHS-001 and CYB-002, course page, About, a lesson, knowledge check, resources and final quiz at 375, 768 and 1440 px: no horizontal overflow, no error states. Defect found and fixed: paragraphs in lesson text had no gap (PR #94, with a test that fails on the old code). On phones the reading text opens from "Lesson details" (approved design CM3-4/G15; unchanged).

## 3. Old demonstration courses

Courses, enrolments, progress, attempts and certificates are never deleted (decision F8, enforced by database triggers). Removing those triggers would be the destructive shortcut the brief rules out, so:

- Archived (audited `archive_course`): ZZ M2 Admin Course, ZZ Certificate Check Course. With the 2 already archived, 4 archived courses keep their frozen content (5 modules, 8 lessons).
- 8 draft courses (ZZ M2 Org Course, ZZ M2 Public Course v2, ZZ M2 Clone of Archived, ZZ M2 Platform Course, ZZ M2 Org Course title 1, ZZ P2 Isolation Check., ZZ P3 Test Check., DPO): all content removed, renamed "Retired demo - …", audit entry `course.retired_demo` each. Drafts are never visible to learners and cannot be published empty.
- Result: 14 published courses on staging, all of them the new ones; none in the public catalogue.
- Retained (cannot be deleted under F8): 4 enrolments, 6 progress records, 4 quiz attempts with 10 answers, 1 certificate, and the 12 course rows.

## 4. Certificate

- One certificate: "ZZ Certificate Check Course", ZZ Test Org B, completed 9 December 2026, status `emailed`, PDF kept in the `certificates` bucket (36,906 bytes). Created by the synthetic certificate test of 9 December.
- Kept unchanged and still verifiable. It truthfully records that test completion; archiving the course does not change it.
- No new certificate was generated: a certificate states that a named person completed a course, and the holder has not completed a replacement course. The new courses' certificate path is proven by the staging test above (record created on completion, then rolled back).

## 5. Remaining items (genuine)

1. Delete the temporary branch `tmp/course-import-payload` (holds only the encrypted file; this session cannot delete branches). GitHub UI: Branches → delete.
2. Review and merge PR #93 (tooling and these records) and PR #94 (paragraph gap), then promote #94 to staging.
3. Pilot videos: YouTube videos are allowed only in public courses (P16), and these courses are organisation-only. Attaching the pilot videos needs either the private video path (Supabase Storage) or an owner decision on P16.
4. Further client organisations get their own copy (run the import with that organisation as owner). One shared AQS course for several organisations needs a schema change ("contract-based access", deferred).
5. Editorial: many final questions in courses 2–14 share generic wrong answers; legal and local details need checking before production.
6. Drop schema `aqs_backup_course_import` once the owner signs off.

## 6. Status

The course-import workstream is closed. Work returns to the planned roadmap (`docs/progress/autonomous-run-2026-12-15.md`, section C).
