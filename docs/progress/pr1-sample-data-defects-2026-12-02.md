# PR-1 sample-data defects (Franco's report, 1 December 2026): fixes and open choices

Prepared by Claude for Franco (frontend owner), 2 December 2026. These are design-preview sample data
(`src/dev/`, `src/pages/`, task A14). They are **not** part of PR-1: PR-1 carries the 23 November work
unchanged (A-18). This branch is a follow-up for Franco to take after G-A, when Owen decides when
(handoff register #19). Not browser-tested (no browser in Claude's workspace).

## Fixed on this branch (plain data errors)

1. **"Introduction to Regression" lesson count and duration.** The learner dashboard's "new" card said
   "4 modules · 12 lessons" and "2h 10m". The course page computes the same course from
   `SAMPLE_MODULES` as 4 modules, 11 lessons, 1h 58m (checked by bundling `sample-course.ts`). The card
   now says the same. File: `src/pages/LearnerDashboardPage.tsx`.
3. **Aline Mukamana's preview shows Owen's name.** The preview learner is "Aline Mukamana", but the
   dashboard greeting used `firstName: 'Owen'`. Now `'Aline'`. One preview test expected
   "Welcome back, Owen" and is changed to "Welcome back, Aline" (`e2e/course-completion.spec.ts:72`),
   because the old expectation recorded the defect.

## Not changed: each needs Franco's choice of counting rule for the previews

2. **The lesson player's count disagrees with the course page.**
   - Facts: the course page counts all 11 outline rows, including the quiz "Check your understanding". The
     preview player and progress count only the 10 playable lessons (`playableLessons()` in
     `src/dev/sample-course.ts`; `src/dev/sample-learning-service.ts`). The live app counts quizzes as
     lessons everywhere (`orderedLessons`, `progressOf` in `src/live/learner-model.ts`).
   - Choice A, follow live: count the quiz in the player and progress, and mark the quiz row done when
     the preview quiz is passed. Other sample courses in `sample-public-catalog.ts` also have quiz rows
     with no quiz page, so their progress could never reach 100% unless they get the same treatment.
     Tests to update: `e2e/learner-lesson.spec.ts:25` ("Lesson 6 of 10"),
     `e2e/learner-catalog-my-courses.spec.ts:98` ("0 of 10 lessons").
   - Choice B, keep the player rule: make the course page say "10 lessons · 1 quiz" (a wording change on
     a design preview, A-22).
4. **Northgate Logistics learner counts differ** (Platform Admin list 20, Members page Learners tab 21).
   - Facts: 20 active learners and 1 deactivated learner (David Mensah) in
     `src/dev/sample-org-admin-service.ts`. The admin list counts active learners. The preview Members page
     counts every listed member, including the deactivated one. The live Members page lists active members
     only and adds "N suspended or removed (not listed)" (`LiveOrgMembers.tsx:206`).
   - Choice A, follow live: list and count active members only, with the same note. Tests pin "24 members"
     (`e2e/org-admin-pages.spec.ts:20, 29, 37`), and the preview would stop showing the deactivated status.
   - Choice B, keep the list: count active members in the tabs and say "1 deactivated" in the note.
