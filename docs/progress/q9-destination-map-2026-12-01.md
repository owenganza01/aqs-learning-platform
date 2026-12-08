# Q-9 recovered fixes: where each change belongs (destination map)

Prepared by Claude, 1 December 2026, for Owen. **Nothing was folded, merged or applied.** This map shows
where each change on `be/q9-recovered` belongs if Owen folds it into the approved WP-A stages before G-A
(the alternative is merging this branch straight after PR-6, before any of 0024–0028 reaches staging).

Method: for each file the branch changes, the stage that changed that file (`integration` → PR-1 … PR-6)
was found by comparing consecutive stages. Every code file was changed by exactly one stage, so each
change has a single destination. The 900 test was split line by line in WP-A; its two changed lines are
the A4 decline reason (0025), so they go to PR-3.

| File | Change | Lines | Destination |
| --- | --- | --- | --- |
| `docs/staging-update-pack-4.md` | changed | +15/-5 | PR-1 |
| `docs/runbooks/email-delivery.md` | changed | +37/-0 | PR-2 |
| `supabase/functions/_shared/email-provider.ts` | changed | +12/-0 | PR-2 |
| `supabase/functions/_shared/email-templates.ts` | changed | +20/-4 | PR-2 |
| `supabase/functions/email-send/index.ts` | changed | +7/-0 | PR-2 |
| `supabase/functions/email-send/send.test.mjs` | changed | +90/-1 | PR-2 |
| `supabase/functions/email-send/send.ts` | changed | +67/-1 | PR-2 |
| `supabase/migrations/20261123120000_0024_email_outbox.sql` | changed | +21/-1 | PR-2 |
| `e2e-live/live-onboarding.spec.ts` | changed | +19/-6 | PR-3 |
| `e2e-live/live-platform-control-center.spec.ts` | changed | +4/-2 | PR-3 |
| `src/live/data/onboarding.ts` | changed | +7/-1 | PR-3 |
| `src/live/pages/admin/LiveOrganizationRequestDetail.tsx` | changed | +28/-13 | PR-3 |
| `supabase/functions/organisation-request/index.ts` | changed | +2/-2 | PR-3 |
| `supabase/functions/organisation-request/request.test.mjs` | changed | +16/-0 | PR-3 |
| `supabase/functions/organisation-request/request.ts` | changed | +22/-0 | PR-3 |
| `supabase/migrations/20261123130000_0025_onboarding_activation.sql` | changed | +36/-12 | PR-3 |
| `supabase/rollbacks/0025_onboarding_activation.rollback.sql` | changed | +6/-1 | PR-3 |
| `supabase/tests/database/098_onboarding_activation.test.sql` | changed | +38/-1 | PR-3 |
| `supabase/tests/database/900_api_exposure.test.sql` | changed | +2/-2 | PR-3 (A4 line, split by line as in WP-A) |
| `docs/runbooks/certificates.md` | changed | +13/-0 | PR-4 |
| `supabase/functions/certificate-generate/render.test.mjs` | changed | +26/-2 | PR-4 |
| `supabase/functions/certificate-generate/render.ts` | changed | +66/-3 | PR-4 |
| `supabase/functions/certificate-generate/worker.test.mjs` | changed | +16/-1 | PR-4 |
| `supabase/functions/certificate-generate/worker.ts` | changed | +10/-5 | PR-4 |
| `supabase/migrations/20261123140000_0026_certificates.sql` | changed | +20/-4 | PR-4 |
| `supabase/tests/database/099_certificates.test.sql` | changed | +31/-3 | PR-4 |
| `supabase/tests/database/100_review_fixes_2026_11_23.test.sql` | changed | +27/-1 | PR-6 |
| `docs/owner/owner-authorisation-checklist.md` | new | +39/-0 | Owen's choice (new document) |
| `docs/owner/owner-decision-register.md` | new | +26/-0 | Owen's choice (new document) |
| `docs/runbooks/staging-domain-admission-checks.md` | new | +83/-0 | Owen's choice (new document) |
| `docs/security/security-review-2026-11-25.md` | new | +243/-0 | Owen's choice (new document) |

## Evidence (sandbox, scratch folder, nothing committed to the stage branches)

Each group was applied with `git apply` onto its stage (and the earlier groups below it):

| Stage with the fixes folded in | Database tests | Edge Function tests | Rollback checks |
| --- | --- | --- | --- |
| PR-2 + PR-2 group | 1,459 in 28 files pass | 98 pass | 10 pass |
| PR-3 + PR-2, PR-3 groups | 1,582 in 29 files pass | 112 pass | 11 pass |
| PR-4 + PR-2, PR-3, PR-4 groups | 1,663 in 30 files pass | 133 pass | 12 pass |
| PR-6 + all groups (= this branch) | 1,822 in 34 files pass (earlier run) | 137 pass | all pass |

Also on the folded PR-4 state: type check, lint, e2e type check, unit tests 84/84 pass.
Not run: browser tests, CI, staging.

The PR-1 group is one document, `docs/staging-update-pack-4.md`, which sits in the PR-1 cut. PR-1 is Franco's
pull request, so Owen decides whether this document change goes with PR-1 or with his own documents.
