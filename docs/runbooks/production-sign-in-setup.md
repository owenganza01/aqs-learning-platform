# Set up sign-in and email in production

For the owner. Written 26 December 2026 and **carried out the same day**, except for `AQS_REQUEST_HASH_SALT`; results in `docs/production-results-2026-12-26.md`. Keep it for
replacing a secret or an admin. It covers Google sign-in, the two admin accounts, email and four secret values.
The site stays closed afterwards: sign-ups end up off again, and opening it needs your written approval.

**Four rules**
- Check the project name at the top of every Supabase page: **aqs-production**, not aqs-staging.
- Type or paste secret values only into the fields named here. Never into a chat, an email or a file. Claude never needs to see them.
- Follow the order. The admin accounts come before email on purpose: until email works, a stranger can't confirm a new account.
- An account can't be deleted once it exists, so sign in only with the two accounts you have chosen.

**Have ready**
- The Google account that owns the Google Cloud project `aqs-learning-local`. It already holds the sign-in set-up for staging.
- The Gmail account AQS sends from, the same one as on staging, with 2-Step Verification on.
- **Your decision: the two Platform Admins.** They should be two different people, each with their own Google account. One proposes a course and the other approves it, so two accounts
  of one person would pass the system's check but not its purpose.

Already done, nothing to change: the site address and return address in Supabase, `SITE_URL`, `ALLOWED_ORIGINS`, `EMAIL_PROVIDER`, `GMAIL_SMTP_USER` and `EMAIL_FROM` (22 December).

## Step 1. Create the Google sign-in client
1. Open [Google Auth Platform, Clients](https://console.cloud.google.com/auth/clients) and choose the project `aqs-learning-local` at the top.
2. Select **Create client**. For the application type, choose **Web application**. Name it `AQS production (Supabase)`.
3. Under **Authorized redirect URIs**, add exactly this, with nothing after it:
   `https://pxefqjltxpbuofflyndf.supabase.co/auth/v1/callback`
4. Leave **Authorized JavaScript origins** empty. Select **Create**.
5. Keep the window open. It shows the client ID and the client secret, and **the full secret is shown only this once**.

Don't change the client called `AQS staging (Supabase)`.

## Step 2. Turn on Google in Supabase
1. Open [aqs-production, Google provider](https://supabase.com/dashboard/project/pxefqjltxpbuofflyndf/auth/providers?provider=Google).
2. Turn on **Enable Sign in with Google**.
3. Paste the client ID into **Client IDs** and the client secret into **Client Secret (for OAuth)**.
4. Leave **Skip nonce checks** and **Allow users without an email** off. Check that **Callback URL (for OAuth)** is the address from step 1. Select **Save**.

You have finished when Google shows as enabled in the list. Leave Apple, Facebook and LinkedIn off.

## Step 3. Create the two Platform Admins
Do this in one go, so that sign-ups are on only for a few minutes.

1. Open [aqs-production, Sign In / Providers](https://supabase.com/dashboard/project/pxefqjltxpbuofflyndf/auth/providers). Turn on **Allow new users to sign up** and select **Save changes**.
2. Each person opens [the production sign-in page](https://aqs-learning-s9bt.onrender.com/sign-in) in their own browser, selects **Continue with Google** and picks their account.
   They arrive as an ordinary learner without an organization. That is right.
3. Turn **Allow new users to sign up** off again and select **Save changes**.
4. Open the [SQL editor](https://supabase.com/dashboard/project/pxefqjltxpbuofflyndf/sql/new). Run this once for each person, with the two parts in angle brackets replaced:
   ```sql
   select private.grant_platform_admin(
     (select id from auth.users where lower(email) = lower('<their Google email address>')),
     '<your name>',
     'Production set-up');
   ```
   "No active profile" means the address doesn't match an account. Nothing has changed; check the spelling.
5. Run this. Both numbers must be 2:
   ```sql
   select (select count(*) from public.platform_admins) as platform_admins,
          (select count(*) from auth.users) as accounts;
   ```
6. Each person reloads the site. They can now open [the admin pages](https://aqs-learning-s9bt.onrender.com/admin).

If there are more than 2 accounts, stop and tell Claude the number.

## Step 4. Create the Gmail app password
1. Signed in to the sending Gmail account, open [App passwords](https://myaccount.google.com/apppasswords). If the page isn't available, turn on 2-Step Verification first.
2. Create one named `AQS production`. Keep the window open for steps 5 and 6. When you type the password, leave out the spaces.

Google cancels app passwords whenever the account's own password changes. Email from AQS then stops until you repeat steps 4 to 6 with a new one.

## Step 5. Turn on sign-in emails
These are the "confirm your account" and "reset your password" emails.

1. Open [aqs-production, SMTP settings](https://supabase.com/dashboard/project/pxefqjltxpbuofflyndf/auth/smtp) and turn on **Enable custom SMTP**.
2. Fill in the fields and select **Save changes**:

   | Field | Value |
   |---|---|
   | Sender email address | the sending Gmail address |
   | Sender name | `AQS E-Learning` |
   | Host | `smtp.gmail.com` |
   | Port number | `465` |
   | Username | the sending Gmail address |
   | Password | the app password from step 4 |
3. Open [Rate Limits](https://supabase.com/dashboard/project/pxefqjltxpbuofflyndf/auth/rate-limits). Set **Rate limit for sending emails** to **5** and select **Save changes**.
   Saving the settings above raises it to 30, and Gmail's daily limit is shared with AQS's other emails.
4. To test, open [Forgot your password?](https://aqs-learning-s9bt.onrender.com/forgot-password) while signed out and enter one of the two admin addresses. An email should arrive. Don't follow its link.

## Step 6. Enter the four secret values
1. In the [SQL editor](https://supabase.com/dashboard/project/pxefqjltxpbuofflyndf/sql/new), run this. Only you see the result, so don't share your screen or take a picture:
   ```sql
   select 'EMAIL_SEND_SECRET' as name,
          (select decrypted_secret from vault.decrypted_secrets where name = 'aqs_email_send_secret') as value
   union all
   select 'CERT_GENERATE_SECRET',
          (select decrypted_secret from vault.decrypted_secrets where name = 'aqs_cert_generate_secret')
   union all
   select 'AQS_REQUEST_HASH_SALT', encode(extensions.gen_random_bytes(32), 'hex');
   ```
   The first two already exist in the database, and the settings must match them exactly. The third is new each time you run it. Use it once.
2. In another tab, open [Edge Function Secrets](https://supabase.com/dashboard/project/pxefqjltxpbuofflyndf/functions/secrets). Under **Add or replace secrets**, use **Add another** to make four rows, then select **Bulk save**:

   | Name | Value |
   |---|---|
   | `EMAIL_SEND_SECRET` | from the result above |
   | `CERT_GENERATE_SECRET` | from the result above |
   | `AQS_REQUEST_HASH_SALT` | from the result above |
   | `GMAIL_SMTP_APP_PASSWORD` | the app password from step 4, without spaces |
3. Check that all four names are listed under **Custom secrets**. Then close the SQL result, the Google window and the app password window.

**From here, anyone can send a workspace request** from the public form, because `AQS_REQUEST_HASH_SALT` switches it on. The form asks for real contact details. To keep
it closed until launch, leave that one row out and add it on launch day.

## When you have finished
Tell Claude which steps are done. With your approval, Claude then:
1. checks, without seeing any value, that sign-ups are off, there are exactly two admins and two accounts, the stored Google identities have the right form, and the two shared
   secrets match the database (by comparing checksums);
2. switches on two scheduled jobs, `aqs-email-send` and `aqs-certificate-generate`, and checks that both answer without an error. `aqs-youtube-upload` stays off.

Approval wording:
> I approve the read-only checks on `aqs-production` and switching on the scheduled jobs `aqs-email-send` and `aqs-certificate-generate` there. If a check fails, switch both off and tell me.

## If something goes wrong
| What you see | What to do |
|---|---|
| Google says `redirect_uri_mismatch` | Compare the address in step 1 letter by letter. Google can need from 5 minutes to a few hours to apply a change |
| Google says "Too many failed attempts" | Stop trying there. Use a browser where that account is already signed in |
| The client secret is lost | Google Cloud, Clients, the production client: add a new secret, paste it in step 2, then remove the old one |
| A plain page saying "provider is not enabled" | Google isn't on in aqs-production (step 2), or it was turned on in aqs-staging |
| Google sign-in returns without signing in | **Allow new users to sign up** was off for a first sign-in (step 3) |
| No password email after 5 minutes | Check spam, then the app password and port 465 (step 5). Five emails an hour is the limit |
| You ran the wrong person's address in step 3 | `select private.revoke_platform_admin((select id from auth.users where lower(email) = lower('<address>')), '<your name>', 'Wrong account');` |

**To undo everything:** turn off Google and custom SMTP, delete the four secrets, and delete the production client in Google Cloud. The two accounts stay, but the line above removes their admin role.

## Not part of this guide
Before real people use the site: the home page, privacy and terms links on Google's consent screen still point to staging, and the sign-in emails use Supabase's standard wording unless you change it.
YouTube, video storage and the form's extra security check come later. The full list is in section 9 of `docs/production-release-package.md`.
