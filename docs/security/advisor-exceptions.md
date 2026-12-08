# Supabase security advisor: accepted findings

Checked on `aqs-staging` on 2 December 2026 (migrations 0001–0021) and again on 7 December 2026 (migrations
0001–0031; read-only). Each finding
below is deliberate. A test pins it, so any change shows up in CI.

| Advisor finding | Level | Why it stays | Pinned by |
| --- | --- | --- | --- |
| `security_definer_view` on `public.course_instructor_names` | ERROR | Public course pages show instructor names to visitors who are not signed in. The project rule is that `anon` may execute no function (`900_api_exposure` test 5), so a view running with the caller's rights cannot read these names. The view shows only `course_id` and `display_name`, only for active Instructors on published public courses of active organizations and platform courses (0013, Q-07-6), and keeps `security_barrier`. | `281_permission_matrix_gaps`: columns are exactly these two; `security_barrier` is on; it is the only owner-rights view in `public`. `050_courses`: which names appear. |
| `authenticated_security_definer_function_executable` (96 functions on 2 Dec; 123 on 7 Dec after 0022–0031) | WARN | The AQS API is these functions: each checks the caller itself, with an empty `search_path`, and is on the approved list. On 7 Dec all 123 names on staging were found in the `900_api_exposure` allow-list. | `900_api_exposure` tests 6–7 |
| `rls_enabled_no_policy` on `lesson_caption_tracks`, `video_submissions`, and since 0026 `certificate_templates`, `certificates` | INFO | No direct table access is intended; reads go through checked functions. On 7 Dec none of the four grants any table right to `anon` or `authenticated` on staging. | `900_api_exposure` |
| `auth_leaked_password_protection` disabled | WARN | Not a database finding. It is a hosted Auth setting available on the Pro plan and above (Supabase password-security guide, checked 2 Dec 2026); the organization is on the free plan. Email-and-password sign-in is live on staging since 7 Dec 2026, so this is now a real gap: staging relies on the free password policy (8+ characters, upper, lower, digit) instead. Turning it on needs the Pro plan: an owner cost decision before production. | — |

How to re-check: Supabase dashboard → Advisors → Security, or the `get_advisors` API, after each staging update.
