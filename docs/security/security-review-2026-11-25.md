> **Recreated on 1 December 2026** from the record of the 25 November 2026 session (that chat's turn 6, the
> document as written then). The text below is that review, unchanged. Its fixes for M1, M2, L3 and I8 are on
> branch `be/q9-recovered`. L1 (staging header check), L2, L4 and I1–I7 remain as the review left them.

# Security and tenant-isolation review: email outbox, onboarding activation, certificates, multi-document upload, 0028

**Date:** 25 November 2026
**Code:** `/home/claude/repo` (`integration` 5be29c6 plus the uncommitted patch). Read only. Nothing hosted was contacted.
**Reviewer:** independent. I did not write any of the reviewed code.

> **The code changed while I was reviewing it.** `supabase/migrations/20261123130000_0025_onboarding_activation.sql` and `supabase/rollbacks/0025_onboarding_activation.rollback.sql` were rewritten at 00:32:37 (+0200). That edit added `applicant_reason` and a 3-argument `decline_organization_request`. I re-read both changed areas, and the sandbox runs below used a copy taken after that edit. Any later edit is outside this review.

## 1. Scope

- Migrations 0024 (email outbox), 0025 (onboarding activation), 0026 (certificates), 0027 (multi-document upload) and 0028 (security fixes), and their rollbacks.
- The storage buckets and policies those migrations add: `organisation-request-documents`, `certificate-templates`, `certificates`, and the policy `aqs_certificate_templates_insert`.
- Edge Functions: `email-send`, `email-webhook`, `certificate-generate`, `certificate-url`, `certificate-verify`, `organisation-request`, `invitations`, `media-url`, and `_shared` (`core.ts`, `http.ts`, `email-provider.ts`, `email-templates.ts`).
- Frontend data paths: `src/live/data/certificates.ts`, `orgAdmin.ts`, `src/lib/workspace-request.ts`, `LiveVerifyCertificatePage.tsx`, `LiveOrganizationRequestDetail.tsx`, `LiveOrgCertificates.tsx`, `LiveOrgInvitations.tsx`.
- Context documents: the P10 review of 20 November, the session-2026-11-23 notes and REVIEW-FIXES.md.

## 2. Method

1. I read every new or replaced SQL function, grant, revoke, RLS setting, trigger and storage policy. For each one I checked:
   - whether it is `security definer` with an empty `search_path`;
   - whether it checks the caller before it reads anything;
   - its grants;
   - whether it can leak data across organisations.
2. I read every Edge Function path in scope and traced each one to the SQL function it calls.
3. I ran these checks in the throwaway sandbox (as `dbrun`, socket only, copy in `/tmp/rev-db`):
   - **Full pgTAP suite:** 34 files, 1,813 tests, all pass.
   - **Rollback catalog check (`rollback-check.sh`):** 0014 and 0016–0028 all pass. The check compares only the schema and catalog, not data rows such as bucket rows.
   - **Edge Function unit tests (`npm run test:functions`):** 128 of 128 pass.
4. I wrote a throwaway pgTAP probe for M2 (`/tmp/rev-db/probe/zz_probe_cert.test.sql`), and it passed. The probe changed no repository file.

## 3. Summary

| Severity | Count | Findings |
| --- | --- | --- |
| High | 0 | — |
| Medium | 2 | M1 (anonymous request form: email relay and global-cap denial of service), M2 (certificate generator: a poison row is retried forever and blocks other organisations' certificates) |
| Low | 4 | L1–L4 |
| Info | 8 | I1–I8 |

I found no way for one organisation to read another organisation's data. None of the findings exposes a token, a secret or personal data to anyone who should not have it.

## 4. Findings

### M1 (Medium). The anonymous request form sends AQS-branded email to any address, and its global cap can block real applicants

- **Where:**
  - `0025_onboarding_activation.sql:296` (the global lock), `:303–313` (the limits), `:473` (`enqueue_email('org_request_received', v_cemail, …)`).
  - `_shared/email-templates.ts:268`: the subject is `We've received your request for ${organization_name}`, and the body includes `contact_name`.
  - `organisation-request/request.ts`, `callerAddress()` (about line 233).
- **Attack:**
  - **Email relay.** Anyone, without signing in, can submit the form with `contact_email` set to a victim's address. They also choose `organization_name` and `contact_name`: up to 200 characters each, free text that can include a URL or a phishing line.
  - AQS then sends the victim an email from its own sending domain. The attacker's text is in the subject and the body. The text is HTML-escaped, but mail clients still turn a plain-text URL into a link.
  - Each stored request also queues an email to the AQS operations inbox, and the request is kept permanently, because retention is not decided.
  - **Denial of service.** The per-address limits are 5 stored requests an hour and 20 a day. They are keyed on a single IP address, so an attacker with a few addresses gets past them. An IPv6 user typically has a whole /64 (2^64 addresses).
  - Once past them, the attacker only needs 30 requests an hour to keep the global cap full. While it is full, every real applicant is told "the request service is busy" (54000, HTTP 429).
- **Why it matters:**
  - AQS's sending reputation, since the provider can suspend the account or the domain after complaints.
  - Phishing that carries AQS's brand.
  - Availability of the only onboarding route.
  - The global cap added for P10 M1 turned "flood the queue" into "block the queue".
- **Confirmed:** by reading the code. The emails and the cap are exercised by 098 and 095. I did not build a separate probe.
- **Fix (pick one or combine):**
  1. Don't email the applicant until their address has proved itself. Either send a confirmation link and store the request only after the click, or send `org_request_received` only when a Platform Admin starts the review.
  2. Keep attacker text out of the subject and limit what the email body repeats. For example, send only the reference, or strip URLs from `organization_name` and `contact_name` before rendering.
  3. Add a free challenge, such as Cloudflare Turnstile, before anything is stored.
  4. Key the per-address limit on the IPv6 /64 prefix, and on the whole IPv4 address.
  5. Raise the global cap or make it adaptive. For example, refuse only requests whose recipient domain already has N requests this hour, so one attacker cannot exhaust it for everyone.

### M2 (Medium). A certificate whose generation never finishes is re-claimed forever and blocks other organisations' certificates

- **Where:**
  - `0026_certificates.sql:723`: `where (c.status = 'pending' or (c.status = 'failed' and c.attempts < 5))`. There is **no attempts cap for `pending`**.
  - `:726`: the order is `next_attempt_at, created_at`, and `next_attempt_at` never changes for a pending row.
  - `:731`: the lease is 10 minutes.
  - `certificate-generate/render.ts:211` (`PDFDocument.load`) and `:225` (`embedPng` / `embedJpg`): there is no check on dimensions, pages or complexity.
  - `0026:463`: the template's type is the **client-declared** `metadata.mimetype`. The bytes are never checked.
- **Failure scenario:**
  1. An Org Admin of organisation A uploads a template that makes the worker die before it calls `record_certificate_result`. A malicious upload works, and so does a legitimate one. Examples:
     - a 10 MB PNG with very large pixel dimensions, which pdf-lib decodes in full, so the function runs out of memory;
     - a complex 10 MB PDF that goes over the Edge Function's CPU-time limit.
  2. The first learner of A who completes a course queues a `pending` certificate. It is the oldest due row, so every run claims it **first**, together with the next `limit − 1` oldest certificates from **any** organisation.
  3. The worker dies on the first row, so nothing in that batch is recorded. Ten minutes later the lease runs out and the same batch is claimed again.
  4. The result:
     - organisation A's certificate never fails and never stops;
     - up to 9 (default batch) or 24 (`limit` 25) other organisations' certificates are stuck behind it indefinitely;
     - an Edge Function invocation is spent every 10 minutes.
  5. `attempts` grows without bound; the only check is `attempts >= 0`.
- **Confirmed:** by sandbox probe. After the lease ran out 7 times, the pending certificates showed `attempts = 8`, were still `pending`, and could still be claimed. With `claim_certificates(1)` the never-finishing row was always returned first.
- **Fix:**
  1. Apply the cap to every status: `where c.attempts < 5 and (c.status in ('pending','failed'))`. Mark a row `failed` when it is claimed with no attempts left, or set `next_attempt_at` with back-off at claim time, so a crashed row moves to the back of the queue.
  2. In the worker, render each certificate in its own invocation, or claim one at a time. Then one bad template cannot take down a batch.
  3. Check the template when it is created:
     - magic bytes, as `organisation-request` already does;
     - image dimensions, for example at most 6,000 × 6,000 px;
     - PDF page count and load time, by trying a render in `certificate-url` before the template can be activated.

### L1 (Low; needs a staging check). The caller-address key may still be spoofable, or may be the same for everyone

- **Where:** `organisation-request/request.ts`, `callerAddress()`.
- **Spoofable:** `cf-connecting-ip` is trusted as soon as it is present. If any route reaches the function without Cloudflare in front (a custom domain, a direct origin, local or self-hosted), a client can set the header and bypass the per-address limits.
- **Shared by everyone:** if Supabase's internal chain appends its own hop last, the "last `X-Forwarded-For` entry" is a shared proxy address, and every caller shares one hash. All callers together then get 5 stored requests an hour, which is the same outcome as M1. The fallback `'unknown'` also puts everyone in one bucket.
- **Check on staging:** send two requests from different networks, one with a forged `cf-connecting-ip`, and compare the stored `ip_hash` values.
- **Fix:** whatever the staging check shows, document which header the platform guarantees. Prefer the /64 prefix for IPv6 (M1).

### L2 (Low). Unauthenticated multipart bodies of up to 51 MB are buffered before any limit or salt check

- **Where:** `organisation-request/request.ts`, `readSubmission()`. It reads up to `5 × 10 MB + 1 MB` (about line 420), then the FormData parse and each `entry.arrayBuffer()` copy it again, so roughly 2–3 times that in memory. The salt and rate-limit checks come afterwards, in `handle()`.
- **Impact:** repeated invalid uploads cost bandwidth and invocations, and can hit the Edge Function's memory limit. They are recorded only as `rejected` attempts, which are counted but never refused before the body has been read. Data is not exposed.
- **Confirmed:** by reading the code. The platform memory limit is not verified.
- **Fix:** read the request metadata first and reject early on the per-address count, for example with a cheap RPC before reading the body. Alternatively, upload documents directly with short-lived signed upload URLs issued after the request row exists.

### L3 (Low). `queue_invitation_email` does not re-check that the caller is active or still allowed to invite

- **Where:** `0024_email_outbox.sql:715–746`. It checks `auth.uid()` and `invited_by = caller`, but not `private.require_active_user()` or the caller's current role.
- **Scenario:** an Org Admin who has since been suspended, or lost the role, still holds a valid session. They can queue the first email for any pending invitation they created earlier that was never queued. The invitation itself was legitimate, and the email goes once (dedupe), so the impact is small.
- **Fix:** add `perform private.require_active_user();` and require that the caller can still manage the invitation's organisation, for example the same check as `revoke_invitation`.

### L4 (Low). The sender has no lease or ownership token, so late reports apply to whoever holds the row now

- **Where:**
  - `email_mark_failed` and `email_release` (0024:435–483) act on any row in `sending`.
  - `record_certificate_result` (0026:749) acts on any pending or failed certificate.
  - None of them is tied to the claim that started the work.
- **Scenario:** a run that outlives its lease reports after another run has re-claimed the row:
  - email: 15 minutes, which is longer than the Edge Function wall clock, so it is unlikely;
  - certificates: 10 minutes.
  The late report can then overwrite the newer attempt's outcome, or release it early.
- **Impact:** wrong status, or one extra send. For invitations the newest token wins, which is the safe direction.
- **Fix:** have `claim_*` return a random claim id and require it in the mark and record calls.

### Information

- **I1. "Accepted without a message id" is retried** (`_shared/email-provider.ts:86`).
  - If Resend accepted a message but its JSON could not be parsed, the email is sent again.
  - For invitation kinds the idempotency key changes on every attempt (`send.ts`, `idempotencyKey`), so the person gets a second email with a new token, and the first link stops working.
  - Similarly, if the acceptance cannot be recorded after 3 tries, the email is re-sent about 15 minutes later.
  - Both are accepted trade-offs; recording them here.
- **I2. Certificate verification never expires.** `verify_certificate` returns the participant's full name, the course, the organisation and the completion date, from a snapshot. It keeps doing so after the learner's account is anonymised or erased (F8). That is the minimum verification needs, but it should be part of the F8 retention decision: revocation or redaction is listed as "not built".
- **I3. Template contents are org-admin controlled.** PDF templates are copied page by page into the issued certificate, including any link annotations on that page. An Org Admin can therefore put arbitrary links in their own organisation's certificates. This stays inside the trust boundary of that organisation; noted for completeness.
- **I4. Rollback gaps (data, not schema):**
  - The 0026 rollback leaves both buckets and their objects. This is documented, and they stay private with no policies.
  - The 0025 rollback deletes the bucket row, which fails if any objects remain. This is documented.
  - The catalog check passes for all of them.
- **I5. Malformed multipart body gives a 500.** In `organisation-request/request.ts` (about line 433), a multipart `request` field of `null` or `[]` is not type-checked after `JSON.parse`, so it ends in an unhandled TypeError and a 500 instead of a 400. Cosmetic.
- **I6. The legacy (0021) form path stays open indefinitely.** It needs no description, address, representative, terms or administrators, so it is the easier path for spam (M1). Set a date to remove it once the new frontend is live.
- **I7. `certificate-verify` has no rate limit.** Codes have 80 bits, so they cannot be enumerated. Unlimited calls only cost invocations.
- **I8. Control characters from the anonymous form reach email subjects.** Neither `private.request_text` nor the function's `text()` strips them (CR/LF). Resend's JSON API builds the MIME message itself, so header injection is not expected. Stripping `[\x00-\x1F\x7F]` from display fields would remove the question, as the new `applicant_reason` check already does.

## 5. What holds

### Grants, RLS and definer rules

1. Every new client-facing function is `security definer` with `set search_path = ''`. Internal helpers are `search_path = ''` and are revoked from `public`, `anon`, `authenticated` and `service_role`.
2. The new tables are revoked from every API role, including `service_role`:
   - `private.email_outbox`, `email_events`, `email_held_events`, `email_settings`;
   - `private.organization_request_history`, `organization_request_documents`;
   - `public.certificate_templates`, `public.certificates`. These two also have RLS on and no policies.
   - The append-only history tables have triggers that refuse update, delete and truncate.
   - The new tables use identity or uuid keys, so there is no sequence to grant.
3. Each group of functions is executable only by the roles it is meant for:
   - **`service_role` only:** `email_claim_batch`, `email_mark_*`, `email_release`, `issue_invitation_token_for_email`, `email_record_event`, `email_reconcile_held_events`, `submit_organization_request*`, `confirm_*`, `record_organization_request_attempt`, `claim_certificates`, `record_certificate_result`, `verify_certificate`.
   - **`authenticated` only, and each checks the caller first:** the template and certificate readers, the request-review functions and `queue_invitation_email`.
   - **`anon`:** executes nothing (900 test passes).

### Organisation isolation

4. Organisation isolation holds in every place I checked:
   - **Certificates:** `caller_manages_certificates` requires an active Org Admin membership of an **active** organisation, through `authz.has_org_role`.
   - **Org B cannot reach Org A's records:** Org B's admins and Platform Admins are refused for Org A's templates, certificate lists and template files.
   - **Template uploads:** the storage insert policy accepts only `<org-you-manage>/<uuid>.<ext>`. No select, update or delete policy exists on either certificate bucket.
   - **Certificate files:** `certificate_file_access` gives a file only to the owning learner, or to that organisation's admins while the learner is a current active member.
   - **Request documents:** they are reachable only through `organization_request_document_access` (Platform Admins, audited) and a 15-minute signed URL. The bucket has no client policy.
   - **Email status:** `invitation_email_status` returns rows only for Org Admins of the invitation's organisation, or Platform Admins. It returns status only, no address.
   - **Email outbox:** no client path reads it.

### Invitation tokens and D33

5. No token is ever stored in plain text:
   - Outbox rows carry only the invitation id. `email_check_data` refuses any field outside each kind's list.
   - Approval invitations store `sha256(gen_random_bytes(32))`, a hash of bytes nobody ever sees.
   - The token is minted at send time in `email-send`, and only its SHA-256 is stored, through `issue_invitation_token_for_email`.
6. `issue_invitation_token_for_email` rotates the hash only when all of these hold:
   - the email row is `sending`;
   - its kind is an invitation kind;
   - the recipient and organisation match the invitation;
   - the invitation is pending and unexpired;
   - the organisation is not suspended.
   Expiry, role, organisation, email and inviter still cannot change (`invitations_guard`). The transaction-local marker can be set by anyone, but it is harmless, because no client role has `UPDATE` on `invitations`. Each rotation stops every earlier link from working.
7. D33 holds. Approval grants no role. Org Admin invitations become roles only through the unchanged `accept_invitation`, with the matching verified Google identity. No domain is matched, created or enabled during approval (0025).

### 0025 approval

8. Approval is atomic. It runs in one function, under a row lock. Any error, including the "every named admin invited" check (`0025:958`), rolls back the organisation, its profile, the invitations and the emails. Approving the same request again returns the same organisation. A declined request is refused.
9. The approver cannot be a named administrator. The approval is refused when the approving Platform Admin's own address (auth email or profile email, lower-cased) is among the people to be invited (`0025:922`).

### Email webhook

10. The webhook verifies the Svix signature correctly:
    - **What is signed:** the raw body, `id.timestamp.body`, HMAC-SHA256.
    - **Key:** the `whsec_` secret must decode to at least 16 bytes.
    - **Replay window:** ±5 minutes.
    - **Comparison:** constant time across every `v1` signature presented.
    - **Body size:** limited to 64 KB on the bytes actually read.
    - Nothing is passed to the database before the signature is verified.
11. Webhook event handling (0024) holds:
    - Duplicates are ignored by provider event id.
    - Events that arrive before the message id is known are held and applied in order.
    - One advisory lock per provider message id is shared by `email_record_event`, `email_mark_accepted` and `email_reconcile_held_events`.
    - Status only moves forward.

### Email sender

12. Two senders running at once cannot claim the same email (`for update skip locked`). A claim left in `sending` for 15 minutes goes back to the queue. Retries are capped: at most 8 attempts, with back-off of 1–128 minutes. Fixed-content emails reuse one idempotency key.
13. Email templates are safe from injection:
    - every interpolated value is HTML-escaped, attributes included;
    - every link is `SITE_URL` (which must be http(s)) plus a fixed path, a URL-encoded UUID, or a `certificate_path` validated in both SQL and TS (no `//`, no `..`);
    - the invitation token is in the URL fragment;
    - the ops-inbox email leaves out the contact details.
14. Every function that holds a secret refuses to run without it: `email-send` and `certificate-generate` need a secret of at least 32 characters, compared in constant time. I found no secret in the code. Logs carry no recipient, token or link.

### Other paths

15. **`media-url`.** Every kind is still decided by a database function called as the caller. A10's `download: false` only removes the attachment header. The bucket's allowed types contain nothing a browser would run as a page.
16. **0027.**
    - Lesson-file upload goes through the 0018 begin → upload → finish flow, for course staff of an editable draft course only.
    - The content type must be one the bucket accepts, files are limited to 100 MB, at most 50 can be pending per course, and pending entries are cleared after 24 hours.
    - `finish` requires that the pending row exists and the object has arrived.
    - The content type is not compared with the object's stored type, but the bucket's type list still applies, so this is cosmetic.
17. **0028.** Both functions refuse more than 200 ids before reading any course. The grants are restated, and the rollback restores the earlier function bodies.
18. **Public verification** returns only valid, name, course, organisation and completion date. Unknown, queued and failed codes all return `{valid:false}`. Codes are 80 random bits from a uniform alphabet.
19. **Frontend.** No `dangerouslySetInnerHTML`. Request documents open with `noopener,noreferrer`. The website the applicant gave is shown as text, never as a link.

## 6. Recommended order

1. **M2:** a one-line SQL change plus template checks. Apply before 0026 goes live.
2. **M1:** decide on email confirmation or a challenge before the new form is public.
3. **L1:** the staging header check, together with M1.
4. **L3 and L4:** in the next migration.
5. **L2:** with the M1 work.
