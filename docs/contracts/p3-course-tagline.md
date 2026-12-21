# Contract P3-1: course tagline (Phase 3 course presentation)

Plan tasks: Phase 3 (Master Prompt 3, section B: course presentation of the 14 approved courses)
Status: agreed (21 December 2026, owner approval of the database field; backend and frontend by Franco's Claude)
Migration number reserved: 0039

Why a database field: the 14 approved courses are organization-only and the repository is public. Their
taglines are course data, so they stay behind the course row rules and are never written into the app's code.

## Function: public.set_course_tagline(p_course uuid, p_tagline text)

Who may call: signed-in users. The database allows an Organization Admin of the owning organization
(organization course) or a Platform Admin (platform course). Course staff, learners, other organizations
and Platform Admins acting on an organization course are refused (42501).
Returns: nothing.
Errors:
- forbidden (42501): "AQS: only an admin of this course's owner can set its tagline"
- not-found (P0002): "AQS: course not found"
- rule (22023): "AQS: an archived course cannot be changed"
- invalid (23514): longer than 160 characters, or more than one line
Empty and edge cases: a blank or null tagline clears it; the same value again changes nothing. The value is
trimmed. Works on draft and published courses; a published course stays frozen for every other column (P5).
Every change is audited (`course.tagline_set`).
pgTAP contract check: `supabase/tests/database/340_course_tagline.test.sql` (24 tests).

## Table or view columns the frontend reads directly

public.courses: `tagline` (text, may be null). Readable by anon and authenticated under the existing row rules.

## Screens that use it

`/catalog`, `/learn` (dashboard), `/learn/my-courses`, `/courses/:id` (course page). There is no editing
screen in this phase: the 14 approved taglines are set once on staging; a screen can follow if the owner asks.

## Evidence

Sandbox: pgTAP 340 (24/24), 900 exposure allow-list updated, rollback check for 0039.
Staging: applied after a verified backup; see the Phase 3 report.
