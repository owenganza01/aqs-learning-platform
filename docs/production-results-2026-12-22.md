# Production setup — results (22 December 2026)

Owner approval: 22 December 2026 ("you have the approval to set it up"). Owner choices: Supabase Free plan for now,
the free Render web address, open to real users now, Gmail sending until AQS has a domain. The old project
`eeoofujuouquhnxkpffs` was paused by the owner and was not touched.

Evidence labels: **production evidence** = checked on the live production services on 22 December 2026.

## What is live

| Part | Result | Evidence |
| --- | --- | --- |
| Web address | `https://aqs-learning-s9bt.onrender.com` (Render static site `aqs-learning-s9bt`, branch `production`, blueprint `render.production.yaml`) | production: deploy `dep-dcl4t840916s73cq9fu0` Live at commit `d70ccff` |
| Database | Supabase project `aqs-production` (`pxefqjltxpbuofflyndf`, Free plan, eu-central-1) | production |
| Migrations | All 41 applied in order, each file's SHA-256 checked against commit `1993a67` | production: schema fingerprints equal staging (functions 279, columns 490, policies 30, column grants 196, triggers 95, buckets 6, RLS) |
| Edge Functions | 14 deployed from commit `1993a67`, "Verify JWT" off: invitations, media-url, domain-verify, youtube-verify, certificate-verify, certificate-url, certificate-generate, retention-run, organisation-request, email-send, email-webhook, r2-upload, youtube-connect, youtube-upload. `storage-cleanup` is not deployed (by design). | production: `organisation-request` bundle hash equals staging; requests without a session are refused (invitations 401) |
| Site settings | Security headers present (CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy); no `noindex`; unknown paths serve the app; the built app uses the production project only | production |
| Auth | Site URL and redirect URL `…/auth/callback**` set to the production address; email sign-up on, email confirmation on, password at least 8 characters with lower case, upper case and digits (as staging) | production |
| Function settings | `SITE_URL`, `ALLOWED_ORIGINS`, `EMAIL_PROVIDER=gmail_smtp`, `GMAIL_SMTP_USER`, `EMAIL_FROM` set (non-secret values) | production |
| Scheduled jobs | `pg_cron` and `pg_net` enabled; the 4 jobs created as on staging. `aqs-retention-run` is on (daily 02:17 UTC); a dry run answered 200 with all counts 0. The other 3 are off until their secrets are set. | production |
| Job secrets | Random 64-character values created inside Vault (`aqs_email_send_secret`, `aqs_cert_generate_secret`, `aqs_retention_secret`, `aqs_youtube_upload_secret`); never displayed | production |
| Email settings | Daily limits as staging; operations inbox set to the owner's address | production |

## Differences from staging (known, accepted)

- `public.profiles`: production has the `service_role` UPDATE grant that migrations 0002/0012 describe ("service_role keeps UPDATE"); staging lacks it. Left as the migrations define it.
- Security advisor results match staging (the documented exceptions).
- No courses or organisations exist yet: production starts empty. Staging test data ("ZZ Test") is not copied.

## Still to do (owner steps; secrets are entered only by the owner)

1. Supabase Auth custom SMTP (Gmail) — needed before real people can confirm their email.
2. Edge Function secrets: `GMAIL_SMTP_APP_PASSWORD`, `EMAIL_SEND_SECRET`, `CERT_GENERATE_SECRET`, `AQS_REQUEST_HASH_SALT`.
3. Google sign-in: production OAuth client (redirect `https://pxefqjltxpbuofflyndf.supabase.co/auth/v1/callback`).
4. First Platform Admin after the owner's first sign-in.
5. Later, when wanted: YouTube and R2 settings, Turnstile, `AQS_YOUTUBE_CHANNEL_URL`, a custom domain.

## Risks to know

- Free plan: the project pauses after about a week with no activity, and it has no automatic daily backups.
- Gmail sending has a daily limit (about 500 emails a day) and comes from a personal address until AQS has a domain.
