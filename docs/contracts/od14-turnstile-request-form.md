# Contract OD-14: Cloudflare Turnstile on "Request a workspace"

Plan tasks: none added. This closes the open part of security finding M1 (security review, 25 November 2026) and Q-7, as owner decision OD-14 option (b).
Status: agreed (21 December 2026). The owner chose option (b), on the request form only, and created the widget. Backend and frontend are written by the same agent.
Migration number reserved: none

## Edge Function: organisation-request (submission only)

Request: the existing body plus `challenge_token` (string, 1 to 2,048 characters). The token comes from Cloudflare Turnstile with action `request_workspace`. It is never stored.
Required: only when the function secret `TURNSTILE_SECRET_KEY` is set. When it is not set, the function behaves exactly as before.
Check, in this order:
1. The honeypot and the minimum fill time (unchanged).
2. Cloudflare Siteverify, using the secret and the caller's address. The token passes only if all three hold:
   - `success` is `true`;
   - `hostname` is one of the hosts in `ALLOWED_ORIGINS`;
   - `action` is `request_workspace`.
3. Field validation and the database (unchanged).

Errors:
- `invalid` (400), "The security check didn't work. Please complete the security check again …" is returned when the token is missing, empty, too long, refused, expired or reused, or comes from another host or action. It counts against the caller's address, like other refused submissions.
- `unavailable` (503), "Requests can't be sent right now …" is returned when Siteverify can't be reached (8-second limit) or answers `invalid-input-secret`, `missing-input-secret`, `bad-request` or `internal-error`. It is not counted against the applicant.

Caller check: none (public form). `document_url` is unchanged.

## Screens that use it

`/request-workspace`, review step only. The site key comes from `VITE_TURNSTILE_SITE_KEY` and is public. When the key is not set, no check is shown. Cloudflare's script loads only on the review step. "Send request" waits for a token. After any failed send, the check starts again, because tokens are single use.

CSP (`render.yaml`): `https://challenges.cloudflare.com` is added to `script-src` and `frame-src`.

## Roll-out order (staging)

1. Set the site key on Render and deploy the frontend. From then on, the form sends a token. The function ignores it while no secret is set.
2. Deploy the function.
3. The owner types `TURNSTILE_SECRET_KEY` into the function's secure secret field. From then on, the function requires and checks the token.

Undo: remove the secret. The function then accepts requests without a token at once.

## Evidence

- Repository: function unit tests in `request.test.mjs` (7 new tests, fake Siteverify). Live-mode tests in `e2e-live/live-onboarding.spec.ts` (3 new tests, fake Turnstile script, mocked API). These are mocked evidence only.
- Staging: a real token from the deployed form is accepted, a forged token is refused, and a request without a token is refused. Recorded in `docs/progress/turnstile-staging-2026-12-21.md`.
