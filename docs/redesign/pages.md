# Every page: keep, redesign or fix

Written 26 December 2026 from the routes in `src/live/LiveApp.tsx`. This is the page-by-page list the plan of 25 December promised (item 1.4) and that was never written.

- **Redesigned:** rethought from the job people do there, from Figma page 12. "Staging" or "local" says where the new page is.
- **To redesign:** works, but its layout is still the old one or it never had a design of its own.
- **Keep:** one simple job, already clear. It gets the shared styles only.

| Page | Address | Who | Verdict | Where it stands |
|---|---|---|---|---|
| Landing | `/` | Everyone | Redesigned (D) | Staging |
| Find courses | `/catalog` | Everyone | Redesigned (E) | Staging |
| Course details | `/courses/:id` | Everyone | **To redesign** | New facts shown; no design of its own |
| Sign in, sign up | `/sign-in`, `/sign-up` | Everyone | **To redesign** | Works; no design on page 12 |
| Forgotten and new password, invitation, get started | `/forgot-password`, `/reset-password`, `/invite`, `/get-started` | Everyone | **To redesign** with sign-in | Works; no design on page 12 |
| Request a workspace | `/request-workspace` | Organizations | Keep | Steps already; opens at launch |
| Check a certificate | `/verify-certificate` | Everyone | **To redesign** with certificates | Works |
| Help, About, Contact | `/help`, `/about`, `/contact` | Everyone | Keep | Staging |
| Terms, Privacy, Cookies | `/terms`, `/privacy`, `/cookies` | Everyone | Outside this work | Legal text is excluded |
| Learner home, My courses | `/learn`, `/my-courses` | Learner | Redesigned (C) | Staging |
| Lesson | `/learn/…/lessons/:id` | Learner | Redesigned (G) | Staging |
| Knowledge check | `/learn/…/quizzes/:id` | Learner | Redesigned (G) | Staging |
| Final quiz | `/learn/…/quizzes/:id` | Learner | **To redesign** | New warnings and rules; old layout |
| Completion | `/learn/…/complete` | Learner | **To redesign** | Works; old layout |
| My certificates | `/certificates` | Learner | **To redesign** | Works; old layout |
| Profile | `/profile` | Everyone signed in | Keep | One short form |
| Teaching overview, courses | `/o/…/teach`, `/teach/courses` | Instructor | Redesigned (H) | Staging |
| Course workspace, with lessons, quizzes and video | `/o/…/teach/courses/:id` | Instructor, admins | Redesigned (J1 to J12) | Local |
| Preview as learner | `…/preview` | Instructor, admins | Keep | Shows the learner's own page |
| Learners | `/o/…/teach/learners` | Instructor, admins | Redesigned (K11, K14) | Local |
| Organization overview | `/o/…/manage` | Organization Admin | Redesigned (B) | Staging |
| People: members, invitations, email domains | `/o/…/manage/members` | Organization Admin | Redesigned (K1 to K4, K12) | Local |
| Certificates and designs | `/o/…/manage/certificates` | Organization Admin | Redesigned (K5 to K7) | Local |
| Organization details | `/o/…/manage/settings` | Organization Admin | Keep | One short form |
| Platform overview | `/admin` | Platform Admin | Redesigned (A) | Staging |
| Organizations: list, new | `/admin/organizations`, `/new` | Platform Admin | List redesigned (H); form keep | Staging |
| One organization | `/admin/organizations/:id` | Platform Admin | Redesigned (K9) | Local |
| Workspace requests: list | `/admin/requests` | Platform Admin | Keep | Table with filters |
| One request | `/admin/requests/:id` | Platform Admin | Redesigned (K8, K13) | Local |
| Video reviews: list | `/admin/video-reviews` | Platform Admin | Keep | Table with filters |
| One video review | `/admin/video-reviews/:id` | Platform Admin | Redesigned (K10) | Local |
| Courses waiting for approval | `/admin/courses`, `/admin/organizations/:id/review` | Platform Admin | Redesigned (H, J7) | List on staging, approval local |
| Reports | `/admin/reports` | Platform Admin | Keep | Figures and charts for one period; not changed by the redesign |
| Support lookup | `/admin/users` | Platform Admin | Keep | One search, one result |
| YouTube and storage | `/admin/youtube` | Platform Admin | Keep | Set-up page, rarely opened |
| Messages: no access, signed out, not found | several | Everyone | Keep | One message, one way on |

"Keep" is my judgement from the code and the pages on screen. Testing with people who did not build AQS may change it.
