# Legal review pack: Terms of Use, Privacy Policy and Cookie Policy

Prepared 18 December 2026 for review by the AQS Legal Department or legal adviser. **Not legal advice and not
approved text.** It lists where the three provisional documents (supplied 15 November 2026, shown word for word
at `/terms`, `/privacy` and `/cookies`) differ from how the platform actually works. It proposes a factual
direction for each, and lists the decisions only AQS and its adviser can take. Final wording, legal bases and
commitments are for the adviser.

- **Sources:** the documents in `src/content/legal/*.md` (identical to `public/legal/*.pdf`, enforced by
  `tests/unit/legal-text.test.mjs`); the code on `integration`; the staging configuration (staging evidence,
  checked 18 December 2026).
- **How to replace a document once approved:** `docs/legal/README.md`, "Replacing a document". The provisional
  badge stays until the owner sets `LEGAL_CONTENT_FINAL` (`src/content/public-site.ts`).
- **First reviewed:** 20 November 2026. This pack refreshes that review for the platform as it is now (email and
  password sign-in, certificates, Cloudflare R2 video staging, Gmail email).

## 1. What the platform does with personal data (facts for the adviser)

| Data | Where it is held | Who can see it | Kept for (today) |
|---|---|---|---|
| Account: email, full name, sign-in method; for email sign-in a password (stored only as a hash by Supabase Auth) | Supabase (database and Auth) | The person; Platform Admins; Organisation Admins for their own members | Until deleted by AQS (no automatic deletion yet) |
| Google sign-in data: name, picture, verified email, Google Workspace domain (`hd`) | Supabase Auth | As above | As above |
| Memberships and roles (Learner, Instructor, Organisation Admin, Platform Admin) | Supabase | The organisation's admins; Platform Admins | As above |
| Enrolments, progress, quiz answers and results, completions | Supabase | The learner; the organisation's admins and instructors of the course | As above |
| Certificates (name, course, date, verification code; PDF) | Supabase Storage (private) | The holder; anyone with the verification code sees name, course, organisation and completion date | As above |
| Invitations (invited email, role, expiry) | Supabase | The inviting organisation; Platform Admins | As above |
| Workspace requests from prospective clients (organisation details, contact name, email, role, phone, representative, proposed admins, documents) | Supabase and private Storage | Platform Admins | As above |
| A salted hash of the requester's network address (abuse limits) | Supabase | Nobody through the app | Deleted after 1 day |
| Email sending records (recipient, type, status) | Supabase | Nobody through the app (owner in SQL) | As above |
| Course videos before YouTube upload | Cloudflare R2 (private bucket) | Platform Admins reviewing them | Deleted automatically once YouTube has the video |
| Public-course videos | YouTube (AQS channel, Unlisted) | Anyone with the course | Until removed |
| Audit logs (who changed roles, settings, reviews) | Supabase | Platform Admins | Not deleted |
| Sign-in sessions, including network address and browser (Supabase Auth) | Supabase Auth | Nobody through the app | Managed by Supabase |
| Browser storage | The user's browser | The user | Sign-in session (local storage); invitation link token (session storage, cleared after use); resumable video upload state for instructors (local storage, cleared when the upload completes) |

**Service providers and locations** (staging; production not yet chosen):
- Supabase: database, Auth and Storage. Region `eu-central-1` (Frankfurt, Germany).
- Render: website hosting through a global network.
- Google: sign-in (OAuth), Gmail (sending application and sign-in emails), YouTube (video hosting).
- Cloudflare: R2 temporary video storage, and DNS lookups for domain verification. Google DNS is also used for those lookups.

## 2. Issue register

Each row gives the document and section, what it says now, why it needs attention, the input needed and a proposed
direction. Rows marked **Blocks go-live** must be resolved before any real personal data is collected.

| # | Document and section | Current wording or behaviour | Why it needs attention | Input needed | Proposed direction |
|---|---|---|---|---|---|
| L-1 | Terms 27.3 | Contact address `info@info@africaqs.com` | Not a valid address; several sections send people to it | Correct address | Use the address the Privacy Policy gives, if confirmed |
| L-2 | Terms 24.2 | "the effective date is stated at the top of this document" | No date or version appears | Effective date and version | Add a version and date line to all three documents |
| L-3 | Privacy 15 | Refers to a "Document Control section" | No such section exists | Adviser | Add it, or point to the version line (L-2) |
| L-4 | Terms 2.1, 14.1, 22.3, 23.1(c) | Refer to an "AQS E-Learning \| Data Security" document | Not supplied or published | Owner | Supply it, or remove the references |
| L-5 | All three | "AQS Learning" and "AQS E-Learning" both used; operator "Africa Quantitative Sciences" | One service, two names; the site says "AQS E-Learning" | Owner: official name | One name throughout |
| L-6 | Privacy 13 | "AQS Learning data is hosted in Rwanda and is not stored or processed outside Rwanda." | **Not accurate:** the database is in Germany, and the website, email, sign-in, video and storage providers operate outside Rwanda (section 1). Supabase offers no Rwanda region. **Blocks go-live.** | Owner and adviser, under Law No. 058/2021 (storage outside Rwanda needs NCSA authorisation) | Decide: (a) host in Rwanda (rules out the current hosted database); (b) obtain NCSA authorisation and describe the transfers; or (c) another lawful basis. Then rewrite section 13 to match |
| L-7 | Privacy 1, 4.1, 4.3, 5, 7.1, 8, 14; Terms 12.2(d) | Messages between users, their content, administrators reading them | The platform has no messaging | Adviser | Remove, or mark "if introduced" |
| L-8 | Privacy 4.1 | "job title and department", "username, login credentials" | Job title and department are not collected (except on workspace requests: the contact's role). Email sign-in does use a password, held only as a hash | Adviser | List the data actually held (section 1) |
| L-9 | Privacy 3, 7.1; Terms 2.1, 5.2, 6.1 | Users are "authorized" by AQS; "accounts are created or approved by AQS"; roles Trainer, Course Owner, Line manager, HR | Anyone can create an account with Google or email. Client organisations admit staff by invitation or by company-email domain. The roles are Learner, Instructor, Organisation Admin and Platform Admin | Owner and adviser | Describe self-registration, client organisations and the real roles |
| L-10 | Privacy 2, 5; Terms 19.2 | AQS is the controller of everything; "AQS may access Accounts, Content and Learning Records" | For a client organisation's staff, AQS probably processes on the organisation's behalf, which needs a data-processing agreement. Platform Admins cannot see organisation-only content by design, so 19.2 promises more access than exists | Adviser | Set out controller and processor roles; align 19.2 with what admins can actually see |
| L-11 | Privacy 8 | Learning records kept "five (5) years after completion"; data "securely deleted or anonymized" when no longer needed | No automatic deletion or anonymisation exists yet, and the retention periods have not been decided. An internal proposal used "account plus 6 years", which conflicts with section 8. **Blocks go-live.** | Owner (retention decisions), then adviser | Decide the periods first; then make section 8 and the platform match |
| L-12 | Privacy 4, 7.2 | Workspace request form not mentioned | The public form collects names, emails, phone numbers, organisation details and documents, and a salted hash of the network address for 1 day | Adviser | Cover prospective-client requests and their retention |
| L-13 | Privacy 4, 6 | Company-domain admission not mentioned | Signing in with Google under a verified company domain makes the person a learner in that organisation automatically | Adviser | Mention it under how accounts are created |
| L-14 | Privacy 7.2 | Service providers named only in general terms | The actual providers are listed in section 1 | Adviser | List them or their categories, with countries (ties to L-6) |
| L-15 | Cookie Policy "How do we use cookies?"; Privacy 4.2 | No functional or third-party cookies; durations "set out in the Cookie Policy" | The site stores only essential items (section 1, browser storage), but the policy has no table of names or durations. Embedded YouTube players (privacy-enhanced domain) can store data once a video plays | Adviser | Add a short table of what is stored; decide how embedded YouTube is described |
| L-16 | Cookie Policy | Title appears twice | Layout fault in the PDF | None | Fix in the final PDF |
| L-17 | Privacy 2 | Names the Data Protection Officer personally | A named individual on a public page | Owner: DPO's agreement, or a role address | Confirm or use a role address |
| L-18 | Privacy 1 | Section list has no numbers | Minor | None | Fix in the final PDF |
| L-19 | Privacy 10 | Breach notice to NCSA within 48 hours, full report within 72 hours | An operational commitment. A monitoring and incident runbook exists for staging; production owners, contacts and on-call are not yet named | Owner | Name the people and contacts before go-live, or adjust the commitment |
| L-20 | Privacy 9 | "logging and monitoring" | Application audit logs exist; no automated alerting is configured | Adviser | Keep general, or describe what exists |
| L-21 | Terms 1.2, 4.1 and the sign-in sentence | "By signing in, you agree to the Terms of Use and confirm that you are at least 18" | Consent is implied: no checkbox and no record of which version was accepted. The workspace request form does record the terms version and time | Owner and adviser | See section 3 |

## 3. Consent: current behaviour and the decision

- **Sign-in and sign-up:** a sentence under the button says signing in means accepting the Terms and being 18 or
  over, with links to the Terms, Privacy Policy and Cookie Policy. There is no checkbox, and no acceptance is
  stored. The sentence itself is provisional (`SIGN_IN_NOTICE` in `src/content/public-site.ts`).
- **Workspace request form:** a required checkbox ("I accept the Terms of Use, I have read the Privacy Policy,
  and I may make this request for my organisation"). The terms version and acceptance time are stored with the
  request.
- **Every public page:** footer links to all three documents. Each legal page shows a "Provisional content"
  badge and a PDF download.

| | A. Keep implied acceptance | B. Record acceptance (version and time) per user |
|---|---|---|
| Evidence | Cannot show who accepted which version | Proof per person and version |
| Work | None | New feature: storage, re-acceptance on new versions, retention. Outside the current scope; needs owner approval |

**Recommendation for the adviser to confirm:** A is common where the legal basis for training records is not
consent (Privacy 5). Ask the adviser whether B is required before real users are admitted.

## 4. Questions for the adviser

1. **Storage outside Rwanda (L-6, L-14):** which route under Law No. 058/2021 applies (NCSA authorisation,
   consent, other)? What must section 13 say, and is registration needed before any real data?
2. **Controller or processor (L-10):** for client organisations' staff, is AQS a processor? Is a data-processing
   agreement template needed for each client?
3. **Retention (L-11):** what periods apply to learning records, certificates, accounts after access ends,
   workspace requests (approved and declined), invitations, email records and audit logs?
4. **Erasure versus certificate verification:** when a person asks for erasure, may a certificate stay
   verifiable (with or without the name) for a period?
5. **Consent record (section 3):** is implied acceptance enough, or must acceptance be recorded?
6. **Age (Terms 4.1):** is a self-declared "18 or over" sufficient?
7. **YouTube embeds (L-15):** does the Cookie Policy need to describe them, or a click-to-load step?

## 5. What the owner provides

- An approved final PDF of each document, with a version and effective date.
- The decisions behind L-1, L-4, L-5, L-6, L-11 and L-17.
- Written approval to set `LEGAL_CONTENT_FINAL`.

Replacing the documents is a content change only: no page, route or style changes (`docs/legal/README.md`).
