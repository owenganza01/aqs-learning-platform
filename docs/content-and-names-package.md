# Content and names package (decision D46)

Prepared 26 December 2026 from staging, read only. The owner approved sections 1, 4, 5 and 6 for
staging on 26 December 2026 (D47); each section says what has been applied. Approved course content is otherwise untouched, and there are no new courses.

## 1. Time to complete
The 14 courses state 2 h 45 min to 4 h 45 min but hold 2,186 to 6,530 words and no video. Proposed time = words at 238 a minute
(Brysbaert 2019) + 1 minute for each knowledge-check question + 1 minute for each quiz question + 15 minutes for the activity,
rounded to 5 minutes. The allowances for questions and the activity are estimates, not measurements: time real learners before
production.

| Course | Stated | Proposed |
|---|---|---|
| Workplace Health and Safety Fundamentals | 4 h 35 min | 75 min |
| Cybersecurity Awareness for Employees | 2 h 45 min | 65 min |
| Data Protection and Workplace Privacy | 3 h 45 min | 65 min |
| Business Continuity and Emergency Preparedness | 3 h 45 min | 60 min |
| Business Ethics, Anti-Bribery and Workplace Compliance | 3 h 45 min | 60 min |
| Customer Service and Client Relationship Management | 3 h 45 min | 60 min |
| Environmental Management and Workplace Sustainability | 3 h 45 min | 60 min |
| Workplace Incident Reporting and Investigation | 3 h 45 min | 60 min |
| Effective Leadership and People Management | 4 h 45 min | 60 min |
| Enterprise Risk Management Fundamentals | 4 h 45 min | 60 min |
| Human Resource Management Essentials | 4 h 45 min | 60 min |
| Internal Auditing and Corrective Action Management | 4 h 45 min | 60 min |
| Project Management Fundamentals | 4 h 45 min | 60 min |
| Quality Management and Continuous Improvement | 4 h 45 min | 60 min |

The other way to close the gap is to write fuller lessons. That is new content, so it is the owner's decision and needs subject
experts, above all for health and safety, legal compliance and data protection.

Applied through "Course facts" (`set_course_facts`, 0046), which is audited. The old time also stands at the start of each summary
("Category: ... · Level: ... · About ..."). The interface hides that part once the fields are filled; the summaries of published
courses can only be corrected through the correction process.

An earlier rule in the code (OD-D) keeps the stated times until the author confirms them, so this waits for the owner too.

**Status:** applied to staging on 26 December 2026, 03:18-03:20 UTC, by that organization's admin through Course facts. Only the time changed.

## 2. Knowledge checks
56 lessons, 276 questions. 52 lessons say "choose an option" but offer none; 105 questions are unfinished sentences ("Scope
includes:"). The new lesson page already shows one question at a time with the answer hidden until asked for, and does not repeat
the wrong instruction. Rewriting the 105 stems as full questions changes approved course text: it needs a subject reader.
Pattern: "A project is:" becomes "What makes a project different from ongoing work?".

## 3. Spelling
The interface is American by owner decision ("Organization", "Enroll"); the course text is British: about 60 different words,
most often "organisation" (84 uses, all 14 courses), "authorised" (56), "labour" (22), "recognise" (18), "behaviour" (15).
Recommendation: change to American spelling, by a reviewed word list rather than a blind replace. "Labour" stays where it is part
of an official name or the title of a law. This is a correction to published lessons.

## 4. Organization names
Rule OD15 requires "ZZ Test" on staging data; the owner's brief of 25 December asks for realistic names. The two conflict, so the
names wait for the owner. Proposed, each looked up on the web on 25 or 26 December with no company found under it (this is not a
trade register check):

| Now | Proposed |
|---|---|
| ZZ Test Org B (14 courses, 5 members) | Tembera Ridge Logistics |
| ZZ Test Org A (3 members) | Larkfield Foods |
| ZZ Test Kestrel Training Ltd (no members) | Marlow Bridge Training |

Renaming uses `rename_organization` (0048). Web addresses keep "zz-test-...", which still marks the data as synthetic, and issued
certificates keep the name printed on them. If approved, OD15 changes to: synthetic organizations keep a "zz-test-" web address.

**Status:** applied to staging on 26 December 2026, 02:22-02:23 UTC, through the Platform Admin's page; three audit entries.

## 5. Who sees the courses
All 14 published courses are for members of one organization, so other accounts see none of them. Recommendation: make them public
**on staging**, so every test account and visitor sees the same catalog. For production this stays a separate decision.

**Two settings, not one (found on staging, 26 December 2026).** All 14 are also "assigned" courses. Public but assigned means everyone
sees a course and nobody can start it: `enrol_in_course` needs public **and** open. To let people start them, set the enrollment policy
to open as well. Assigning by an Organization Admin keeps working either way.

**Status:** applied to staging on 26 December 2026, 03:18-03:20 UTC. The first proposal missed that `private.courses_guard` refuses this change on
a published course; migration 0049 (D48) added an audited way. All 14 are public and open: every account sees and can start them, and
visitors see the outlines but no lesson text. Course pages show the instructor's name to visitors, as designed (0013).

## 6. Old demo courses
11 drafts, none with learners, still fill the lists: 7 in Org B, 3 in Org A, 1 platform course. With 0046 they can be archived
(not deleted). Correction: the second developer made two of them, "ZZ UAT Audit Course" and "ZZ R2 YouTube Test Course". Both are left alone unless that
person agrees.

**Status:** done on 26 December 2026. The other 9 are archived; the last 5 were empty, one of them made by another person's account.
