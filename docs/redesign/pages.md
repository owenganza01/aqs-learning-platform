# Every page: keep, redesign or fix

Written 26 December 2026, updated 27 December, from the routes in `src/live/LiveApp.tsx`. This is the page-by-page list the plan of 25 December promised (item 1.4) and that was never written.

- **Redesigned:** rethought from the job people do there, from Figma page 12. "Staging" or "local" says where the new page is.
- **To redesign:** works, but its layout is still the old one or it never had a design of its own.
- **Keep:** one simple job, already clear. It gets the shared styles only.

| Page | Address | Who | Verdict | Where it stands |
|---|---|---|---|---|
| Landing | `/` | Everyone | Redesigned (D) | Staging |
| Find courses | `/catalog` | Everyone | Redesigned (E) | Staging |
| Course details | `/courses/:id` | Everyone | Redesigned (L1, L2) | Staging |
| Sign in, sign up, check your email | `/sign-in`, `/sign-up` | Everyone | Redesigned (N1 to N3) | Staging |
| Forgotten and new password, invitation | `/forgot-password`, `/reset-password`, `/invite` | Everyone | Redesigned (N4 to N6) | Staging |
| Get started | `/get-started` | Everyone | Keep | Already two clear choices |
| Request a workspace | `/request-workspace` | Organizations | Keep | Steps already; opens at launch |
| Check a certificate | `/verify-certificate` | Everyone | Redesigned (M4) | Staging |
| Help, About, Contact | `/help`, `/about`, `/contact` | Everyone | Keep | Staging |
| Terms, Privacy, Cookies | `/terms`, `/privacy`, `/cookies` | Everyone | Outside this work | Legal text is excluded |
| Learner home, My courses | `/learn`, `/my-courses` | Learner | Redesigned (C) | Staging |
| Lesson | `/learn/…/lessons/:id` | Learner | Redesigned (G) | Staging |
| Knowledge check | `/learn/…/quizzes/:id` | Learner | Redesigned (G) | Staging |
| Final quiz | `/learn/…/quizzes/:id` | Learner | Redesigned (L3 to L8) | Staging. Knowledge checks use the same pages |
| Completion | `/learn/…/complete` | Learner | Redesigned (M1) | Staging |
| My certificates | `/certificates` | Learner | Redesigned (M2, M3) | Staging |
| Profile | `/profile` | Everyone signed in | Keep | One short form |
| Teaching overview, courses | `/o/…/teach`, `/teach/courses` | Instructor | Redesigned (H) | Staging |
| Course workspace, with lessons, quizzes and video | `/o/…/teach/courses/:id` | Instructor, admins | Redesigned (J1 to J12) | Staging |
| Preview as learner | `…/preview` | Instructor, admins | Keep | Shows the learner's own page |
| Learners | `/o/…/teach/learners` | Instructor, admins | Redesigned (K11, K14) | Staging |
| Organization overview | `/o/…/manage` | Organization Admin | Redesigned (B) | Staging |
| People: members, invitations, email domains | `/o/…/manage/members` | Organization Admin | Redesigned (K1 to K4, K12) | Staging |
| Certificates and designs | `/o/…/manage/certificates` | Organization Admin | Redesigned (K5 to K7) | Staging |
| Organization details | `/o/…/manage/settings` | Organization Admin | Keep | One short form |
| Platform overview | `/admin` | Platform Admin | Redesigned (A) | Staging |
| Organizations: list, new | `/admin/organizations`, `/new` | Platform Admin | List redesigned (H); form keep | Staging |
| One organization | `/admin/organizations/:id` | Platform Admin | Redesigned (K9) | Staging |
| Workspace requests: list | `/admin/requests` | Platform Admin | Keep | Table with filters |
| One request | `/admin/requests/:id` | Platform Admin | Redesigned (K8, K13) | Staging |
| Video reviews: list | `/admin/video-reviews` | Platform Admin | Keep | Table with filters |
| One video review | `/admin/video-reviews/:id` | Platform Admin | Redesigned (K10) | Staging |
| Courses waiting for approval | `/admin/courses`, `/admin/organizations/:id/review` | Platform Admin | Redesigned (H, J7) | Staging |
| Reports | `/admin/reports` | Platform Admin | Keep | Figures and charts for one period; not changed by the redesign |
| Support lookup | `/admin/users` | Platform Admin | Keep | One search, one result |
| YouTube and storage | `/admin/youtube` | Platform Admin | Keep | Set-up page, rarely opened |
| Messages: no access, signed out, not found | several | Everyone | Keep | One message, one way on |

"Keep" is my judgement from the code and the pages on screen. Testing with people who did not build AQS may change it.
