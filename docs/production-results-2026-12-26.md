# Production update, 26 December 2026 (Part A)

The owner approved the two settings and Part A of `docs/production-release-package.md` the same day. Production is updated but **not open**: it holds no accounts,
organizations or courses, and nobody can sign up. Opening it is Part B, which needs its own approval. Times are UTC.

| Step | Time | Result |
|---|---|---|
| Sign-ups turned off in Supabase Auth | 10:18 | Confirmed from the public site. Email confirmation stays on; Google sign-in stays off |
| "Release branches" rule on GitHub now covers `production` and requires three checks | 10:21 | Applies to `master`, `integration` and `feature/first-release` too. The owner confirmed their identity to save it |
| Migrations 0040 to 0049, one transaction each | 10:22 to 10:26 | 51 recorded, the latest `20261226120000` |
| `organisation-request` and `email-send`, version 4, from `03780e7` | 10:27 | Bundle checksums equal staging's: `aafde7baa97f…`, `d8de0bd57559…` |
| #193 into `production`, 16 of 16 checks, review bypassed with the owner's approval for this one | 10:32:12 | Merge `92dc9e1`; its files equal `03780e7` |
| Render deploy | 10:32:45 | Live, build `index-CRobJaQz.js` |

## Checks (production evidence)
| Check | Result |
|---|---|
| Structure | The signature equals the expected "after" row and staging's, in all seven parts. Course rules, 139 indexes and all 287 functions' settings and descriptions also equal staging's |
| 14 public pages at 1280, 820, 390 and 320 px | No page errors, automated accessibility findings or sideways scrolling. One known failed request: see "Still open", item 1 |
| Private and unknown pages, signed out | Sent to sign-in, or "We couldn't find that page". No development pages |
| Signed-out calls | 5 tables or schemas and 6 newer functions refused; `courses` answers with an empty list; `invitations` and `media-url` answer 401 |
| Site files | Name only the production project; no secret key |
| Security headers | Unchanged |
| Security advisor | The same findings as staging, less one about leaked-password checking that staging shows |
| Database errors since the start | 10, all refusals caused by the check above |
| Data | 0 accounts, organizations, courses, files and emails. Scheduled jobs unchanged: only retention is on |

**Not checked:** anything that needs an account or a course (every signed-in page, certificates, email), and the way back on production itself.

## Still open
1. "Request a workspace" opens, but sending answers "Requests can't be sent right now": `AQS_REQUEST_HASH_SALT` is not set. `EMAIL_SEND_SECRET` is not set either.
2. Public pages still invite people to create an account. With sign-ups off the form answers "Creating an account this way is not available right now. Try another option",
   and there is no other option yet, because Google sign-in is off too.
3. Everything in Part B of the package.

## Differences from the package
- The functions were deployed with the Supabase command line, as on staging, so the exact files were uploaded.
- For the way back: the previous web version is Render deploy `dep-dcl4t840916s73cq9fu0` (`d70ccff`); the previous function versions come from `1993a67`.
