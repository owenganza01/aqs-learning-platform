# AQS 14-course integration readiness review

15 December 2026. Prepared by Claude.
**Nothing was imported, deployed, merged or pushed.** The staging database was only read.

Evidence labels:
- **package:** the ZIP files;
- **repository:** the code on `integration` at `8042b2a`;
- **sandbox:** a throwaway PostgreSQL 16 database built from every migration;
- **staging:** read-only queries.

## 1. Overall readiness: **Partially Ready**

The 14 packages can go into the platform today **as reading lessons plus a multiple-choice final quiz per course**. No database change is needed for that. This was proven in the sandbox: all 14 courses were created through the platform's own authoring functions, one was published by two Platform Admins, and a learner enrolled in it but could not read the answer keys.

Two things stop a complete, faithful import:
- **No question type for written answers.** Each of courses 2–14 has 20 written-answer knowledge-check questions, 4 short-answer questions and 2 applied cases. The platform's quiz types are single choice and multiple choice only, and it cannot mark written answers.
- **Course 1 (WHS-001) uses an older package format.** Its JSON holds only short lesson summaries. The full lesson text exists only in `course.md`.

These need owner decisions (section 8) before the real import.

## 2. Package inspection

All 14 folders are present. All 14 `course.json` files are valid JSON. No duplicated IDs, broken answer keys, empty fields or broken reference links were found.

| Course | Modules / lessons | Knowledge checks | Final MCQ | Short answers / cases | Pass mark | Notes |
|---|---|---|---|---|---|---|
| WHS-001 | 4 / 19 | 16 inside modules (6 multiple choice, 10 written) | 12 | 3 / 1 | 80% | Older format (v1.1). See below |
| CYB-002 | 4 / 16 | 20 written | 16 | 4 / 2 | 80% | 1 final question repeats a knowledge check |
| DPP-003 | 4 / 16 | 20 written | 16 | 4 / 2 | 80% | — |
| QMO-004 | 4 / 16 | 20 written | 16 | 4 / 2 | 80% | — |
| INC-005 | 4 / 16 | 20 written | 16 | 4 / 2 | 80% | 4 scenarios; 2 repeats |
| AUD-006 | 4 / 16 | 20 written | 16 | 4 / 2 | 80% | 4 scenarios; 1 repeat |
| EMS-007 | 4 / 16 | 20 written | 16 | 4 / 2 | 80% | 4 scenarios; 1 repeat |
| ERM-008 | 4 / 16 | 20 written | 16 | 4 / 2 | 80% | 4 scenarios; 1 repeat |
| BCM-009 | 4 / 16 | 20 written | 16 | 4 / 2 | 80% | 4 scenarios; 1 repeat |
| ETH-010 | 4 / 16 | 20 written | 16 | 4 / 2 | 80% | 4 scenarios; 1 repeat |
| LDR-011 | 4 / 16 | 20 written | 16 | 4 / 2 | 80% | 4 scenarios |
| HRM-012 | 4 / 16 | 20 written | 16 | 4 / 2 | 80% | 4 scenarios; 1 repeat |
| CSR-013 | 4 / 16 | 20 written | 16 | 4 / 2 | 80% | 4 scenarios; 4 repeats |
| PM-014 | 4 / 16 | 20 written | 16 | 4 / 2 | 80% | 4 scenarios; 3 repeats |

"Repeats" means a final-assessment question with exactly the same wording as a knowledge-check question in the same course.

**Course 1 "zero module-quiz items": not an omission.** The consolidated report's table is wrong for Course 1. It counted only the `module_quizzes` field, which Course 1 does not have.
- Course 1's knowledge checks are inside each module (`modules[].quiz`): 16 items, 4 per module.
- Its final assessment has 12 multiple-choice questions, 3 short answers and 1 scenario. The table says 16 multiple-choice questions and 0 others.

**Course 1 (WHS-001) also differs in other ways:**
- Its JSON lesson text is a short summary: about 6,600 characters for all 19 lessons. The full text (about 9,400 words) is only in `course.md`.
- `learner_resources` holds titles only. The resource content and the video scripts are only in `course.md`. The files `learner_resources.md` and `video_scripts.md` are missing (the README says this is intended).
- All 12 final-question answers are B or C, so a learner who guesses only B or C does better than chance. Courses 2–14 spread their answers evenly over A–D.
- 5 of its 6 multiple-choice knowledge checks have only two options (yes/no style).
- It has no `total_marks`.

**Other observations (all courses):**
- Lessons are short: about 350–700 characters each in the JSON (roughly 1–2 minutes of reading). The higher word counts in the consolidated report include the whole `course.md`, not only lesson text.
- The package has no thumbnails or images.

**Proposed content corrections.** I changed no content; these are for the content owner:
1. Regenerate WHS-001's `course.json` in the v1.0 format from `course.md`, with the full lesson text and resources. Spread its final answers across A–D. Give its yes/no knowledge checks at least three options. Add `total_marks`.
2. Reword the final-assessment questions that repeat a knowledge check word for word (CSR-013 has 4, PM-014 has 3, INC-005 has 2, seven other courses have 1). Otherwise the knowledge check shows learners the final question in advance.
3. Correct the Course 1 row in `CONSOLIDATED_PRODUCTION_REPORT.md`: 16 knowledge-check items; 12 MCQ, 3 short answers, 1 applied case.

## 3. Technical compatibility

| Package content | Platform storage | Fit |
|---|---|---|
| Course title, ID | `courses.title`; slug from ID and title (for example `cyb-002-cybersecurity-awareness-for-employees`) | Direct |
| Description | `courses.summary` (2,000 characters max; the longest is 448) | Direct |
| Category, level, duration, audience, learning outcomes, version | No columns. Categories are task N-16 (proposed, gate G-B) | Not stored. Could be written into the first lesson or the summary |
| Modules | `course_modules` (title 1–200 characters) | Direct |
| Lessons, objectives, activity | A `reading` lesson; text in `lesson_contents.body` (plain paragraphs and links; no Markdown) | Direct (JSON text is plain) |
| Final multiple-choice questions | A `quiz` lesson: `quiz_questions` (single choice), `quiz_options`, the correct answer in `quiz_option_keys`, the explanation in `quiz_question_explanations`, pass mark 80 | Direct |
| Written-answer knowledge checks (courses 2–14) | No written-answer type | **Gap.** Proposed: show as a self-check reading lesson |
| Short answers and applied cases, with marking guides | No written answers, no manual marking (N-12, N-13 proposed) | **Gap.** Not imported |
| Total marks (36) | The platform scores multiple choice as a percentage | Changes meaning: 80% applies to the multiple-choice part only |
| Scenarios (context, task) | Reading lesson | Direct |
| Scenario answer guides | No assessor-only store | **Gap.** Not imported |
| Resources, references | Reading lesson; or files in `lesson_resources` (needs files) | Direct as text |
| Video scripts | Not learner content; videos go through the R2 and YouTube pipeline once produced | Kept outside the platform |

**Who owns the courses.** AQS courses become platform courses (`owner_type = platform`). The database requires platform courses to be **public**: visible in the public catalogue, with enrolment either open or assigned. Giving only selected client organisations access to AQS courses ("contract-based access") is a deferred decision. If the courses must not be public, they need organisation-owned copies or a schema change. This is an owner decision.

**Publishing** needs two different Platform Admins: one requests, the other approves (P22). Two Platform Admin accounts exist on staging.

## 4. Data preservation

Staging today has 12 courses (2 published), 4 enrolments, 6 progress records, 4 quiz attempts and 1 certificate. None of the planned slugs exist yet.

| Risk | Safeguard |
|---|---|
| Overwriting a course with learner history | The import only **creates new draft courses**. It never updates or deletes existing courses, modules, lessons or quizzes |
| Changing a published course's questions or outline | The database already refuses this: outlines and quizzes freeze on publication. A later content update becomes a new course version: create the new course, publish it, then archive the old one |
| Losing enrolments, progress, attempts or certificates | These rows point to course, lesson and quiz IDs that the import never touches. Archiving keeps every record and certificate (no hard deletion, F8) |
| A half-finished import | Each course is imported in one transaction: either all of it or nothing. It is skipped if its slug already exists (safe to re-run) |
| Rolling back | Imported courses stay drafts until two Platform Admins publish them. Unwanted drafts are archived, not deleted. Take a fingerprint backup (method D) before the import |

## 5. Assessment security

Checked in the repository, on staging (read-only) and in the sandbox:
- **Answer keys:** `quiz_option_keys` holds whether each option is correct. It is readable only by course staff (`authz.is_course_staff`). Learners see only `quiz_options`, which has no correctness column.
- **Explanations:** `quiz_question_explanations` is also staff-only. Learners get explanations only through the review function, and only after their final attempt (`reveal_policy`).
- **Marking:** marking happens on the server (`submit_quiz_attempt`). Learners never receive the keys in order to mark.
- **Sandbox proof:** after enrolling in a published imported course, the learner saw the options but **0 answer keys and 0 explanations**, and could not see the 13 unpublished courses.
- **Marking guides, model answers, scenario answer guides:** the platform has no assessor-only place for them. Anything in lesson text is visible to every enrolled learner. So the import **keeps them out of the database entirely**. The validator fails the import if any of this text appears in learner-visible text (unit-tested).

**Required security action:** none for the proposed import. If marking guides must be stored in the platform, add an assessor-only table (staff-only row security, no learner grants) in a new migration, together with manual marking (N-12 / N-13).

## 6. Required changes

**For the proposed import (no migration):**
- `scripts/course-import/normalize.mjs`, `validate.mjs`, `sandbox-test.mjs` and `tests/unit/course-import.test.mjs`. Written; uncommitted on the local branch `chore/course-import-readiness`.
- A staging import runner. It would run the same import (one transaction per course, skipped if the slug exists) as a named Platform Admin, after a backup. Not written for staging yet: it needs your approval.

**Only if you choose them:**
- Migration: course metadata (category, level, duration, outcomes). Task N-16, gate G-B.
- Migration and screens: written-answer questions and manual marking. Tasks N-11–N-13, gate G-B.
- Migration: an assessor-only table for marking guides (see section 5).
- Frontend: Markdown rendering in lessons. Only needed if content keeps Markdown formatting; the JSON text is plain.

## 7. Testing

| Test | Result | Kind |
|---|---|---|
| JSON validity, required fields, IDs, answer keys, option text, platform length limits, slugs (validator) | 14 of 14 packages pass; 0 errors. Warnings only for WHS-001 (short lessons, answers only B or C, two-option checks) | package |
| No assessor-only text in learner-visible text | 0 leaks in 14 courses | package |
| Normaliser unit tests (both formats, leak detection, invalid keys) | 3 of 3 pass; full unit suite 123 of 123 | repository |
| Sandbox import of all 14 courses through the authoring functions, publication by two admins, learner access | 16 of 16 checks pass. 70 modules, 321 lessons (including knowledge-check, scenario and resource lessons), 14 quizzes, 220 questions, 880 options, 220 explanations, exactly 1 correct option per question | sandbox |
| Staging schema, security policies and current data | Read only; matches the repository | staging |

**Still required:**
- the real staging import with a before-and-after data fingerprint;
- a signed-in look at the imported courses at 1440, 768 and 390 px;
- a learner taking a final quiz end to end on staging;
- a regression run of all suites after any migration you choose.

## 8. Outstanding manual requirements (owner)

1. **Visibility:** publish the AQS courses as public platform courses (public catalogue, enrolment open or assigned), or keep them private to client organisations. Private needs per-organisation copies or a schema change.
2. **Written-answer knowledge checks:** show them as self-check reading (questions only, or with the suggested answers), have them rewritten as multiple choice (content change), or wait for written-answer support (N-11, gate G-B).
3. **Short answers and applied cases:** run the final assessment as multiple choice only (80% of 16 questions) for now, or wait for manual marking (N-12 and N-13, gate G-B).
4. **Course 1 content:** have WHS-001 regenerated in the v1.0 format from `course.md`, or approve that I convert it myself (I would report every change).
5. **The repeated questions and the Course 1 report row** (section 2): the content owner corrects them, or approves keeping them.
6. **Legal and local checks:** the packages themselves say Rwanda legal references and emergency details must be checked before use.
7. **Approval of the staging import**, then the two-person publication.

## 9. Estimated timeline

| Work | Who | Estimate |
|---|---|---|
| Staging import runner, backup, import, verification, screenshots | Claude | Half a day after approval |
| WHS-001 conversion from `course.md` (if approved for Claude) | Claude | 2–3 hours, plus your review |
| Course metadata migration and screens (if approved) | Claude | 1 day |
| Written answers and manual marking (N-11–N-13, if gate G-B is approved) | Claude | Several days |
| Decisions 1–3 | Owner | About 30 minutes |
| Content corrections 4–5 | Content owner | Depends on the author |
| Publication approvals (two Platform Admins) | Owner and a second admin | About 15 minutes |

## 10. Recommended next steps

1. Decide items 1–3 in section 8.
2. Fix or approve the Course 1 conversion and the repeated questions.
3. I write the staging import runner, take a fingerprint backup, and import all 14 courses as drafts. I then check counts, check that no existing data changed, look at the pages at three widths, and confirm a learner cannot see the answer keys.
4. You review the drafts. Two Platform Admins publish them, one course first, then the rest.
5. Later, if approved: course metadata, written answers and manual marking, and videos through the YouTube pipeline.
