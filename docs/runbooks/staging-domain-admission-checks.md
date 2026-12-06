# Staging procedure: joining by company email (tasks 4-1 to 4-8, D40)

**Status:** prepared 25 November 2026. **Not run.** Every step changes staging data or DNS and needs Owen's explicit go.
**Target:** `aqs-staging` (ref `txpaszokduxewyojrnmq`) only. Never `eeoofujuouquhnxkpffs`.
**Why it exists:** 4-1 to 4-7 are merged (#49, #51, #52) and proven in the sandbox (pgTAP 096, the admission concurrency check) and against the mocked API (e2e-live `live-domains`). The plan counts them as finished only after a real-service check. 4-8 is that check: one real join and one real refusal. Mocked DNS and mocked browser runs are not evidence for these tasks.

## Prerequisites (Owen)

| # | What | Why |
|---|---|---|
| P1 | Update 3 is confirmed complete: 0022 and 0023 recorded on staging, `domain-verify` deployed (P8 runbook #53 final checks) | The functions under test |
| P2 | A **test company domain** whose DNS you control (for example a subdomain-free domain you own, or a spare one). Not `gmail.com` or any public provider: those are refused by design (`private.is_public_email_domain`) | 4-3, 4-8 |
| P3 | **One Google Workspace account on that domain** whose Google `hd` claim equals the domain (D33). A plain Gmail address cannot join by domain | 4-4, 4-8 (real join) |
| P4 | One **personal Gmail** test account that is not a member of the test organisation | 4-8 (real refusal) |
| P5 | Account 1 (Platform Admin) and the Org Admin of ZZ Test Org A (Account 2) | 4-5, 4-6 |
| P6 | ZZ Test Org A is **active** | D40: only active organisations admit |

Synthetic data only. Record every account by its role ("Workspace test user"), never its address, in the evidence log.

## Steps

Each step lists the check and how to undo it. Stop at the first failed check and record it.

### Step 1. Platform Admin adds the domain (4-1, 4-5)
Account 1 → Platform → Organizations → ZZ Test Org A → the **Email domains** card → add the test domain.
- **Check:** the domain is listed as *Not verified*, admission *Off*. The TXT record name and value are shown to the Platform Admin: name `_aqs-verification.<domain>`, value `aqs-verification=<32-character token>`.
- **Check (Account 2, Org Admin):** the Org Admin sees the domain and its status but **not** the token.
- **Undo:** Remove the domain on the same screen.

### Step 2. Add the DNS record (Owen, at the DNS host)
Create a TXT record: **name** `_aqs-verification.<domain>` (some DNS hosts want only `_aqs-verification`), **value** exactly `aqs-verification=<token>` as shown in step 1.
- **Check:** from your computer, `nslookup -type=TXT _aqs-verification.<domain> 1.1.1.1` shows the value. DNS can take minutes to hours.
- **Undo:** delete the TXT record.

### Step 3. Verify ownership (4-3)
Account 1 → the domain → **Verify**. The function asks Cloudflare's DNS-over-HTTPS resolver, then Google's if Cloudflare cannot answer.
- **Check:** outcome *found*, status *Verified*, a `domain.verify` audit row (query A below).
- **Negative check first (recommended):** press Verify **before** adding the record (or with a wrong value): outcome *not found*, still *Not verified*.
- **Undo:** Remove the domain.

### Step 4. Switch admission on, then pause and resume (4-5, 4-6, D31)
Account 1 → **Turn on admission**. The function re-checks DNS and switches admission on only if the record is still found.
Account 2 (Org Admin) → Organization → **Invitations** → the **Email domains** card → **Pause admission**, then **Resume admission**.
- **Check:** each change writes one audit row (`domain.enable`, `domain.pause`, `domain.resume`; query A). The Org Admin sees only their own organisation's domains; the Org Admin of ZZ Test Org B sees none of them.
- **Undo:** Pause, or Platform Admin turns joining off.

### Step 5. Real join (4-4, 4-8 part 1)
Sign out. Sign in with the **Workspace test user** (P3) on the live test site.
- **Check (screen):** the one-time "You've joined ZZ Test Org A as a learner" message, once only; signing out and in again shows no second message.
- **Check (database, query B):** exactly one active membership with the **Learner** role only, **no enrolment**, exactly one `domain.admission` audit row.

### Step 6. Real refusals (4-2, 4-8 part 2)
1. Sign in with the **personal Gmail** account (P4). **Check:** no message, no membership (query B shows nothing for it).
2. Account 2 pauses the domain; a second Workspace account on the same domain, if you have one, signs in. **Check:** not admitted. Resume afterwards.
3. Optional: Account 1 removes the Workspace user's membership; the user signs in again. **Check:** not re-admitted (D40: a removed membership is never reactivated).

### Step 7. Permission spot-checks (4-7)
- Learner account opens `/manage/invitations`: refused (no domain controls).
- Org Admin of ZZ Test Org B opens Org A's organisation page by URL: refused.

## Read-only queries (Claude can run these after you authorise read-only access; they change nothing)

A. Audit rows for the domain:
```sql
select occurred_at, action, detail
  from private.organization_audit
 where action like 'domain.%' and org_id = (select id from public.organizations where name = 'ZZ Test Org A')
 order by occurred_at;
```
B. What the Workspace test user received (replace the user id from Authentication → Users):
```sql
select m.status, array_agg(r.role) as roles,
       (select count(*) from public.enrollments e where e.user_id = m.user_id) as enrolments
  from public.organization_memberships m join public.membership_roles r on r.membership_id = m.id
 where m.user_id = '<user id>' group by m.status, m.user_id;
```
Expected after step 5: `active | {learner} | 0`.

## Evidence to record (the plan's 4-8 proof)
Date and time; the commit the test site serves; screenshots of steps 1, 3, 4 and 5; outputs of queries A and B (with addresses removed); the refusal results of step 6. Label everything **real service**.

## Cleanup
Remove the domain (step 1 undo), delete the TXT record, and remove the Workspace user's membership if it should not stay. Synthetic only; log what was left.
