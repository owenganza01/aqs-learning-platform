# AQS tester guide

Page 1 is for the tester. Page 2 is for the person running the test. Give testers page 1 only.

## Page 1: for the tester

Thank you for helping. This takes about an hour. **We are testing the website, not you.** If something is hard, that is what we need to know.

- Go to **https://aqs-learning-staging.onrender.com**. It is a test site: the organizations are invented and nothing you do is for real.
- Sign in only with the **test account on your card**. Please don't type your own name, email address or other personal details anywhere.
- Say out loud what you are looking for. The person beside you won't help unless you decide to give up. Giving up is a useful answer.

| # | What to do | You are done when |
|---|---|---|
| 1 | You work at Larkfield Foods, and they have sent you an invitation. Join them. | The site says you have joined Larkfield Foods |
| 2 | You want to learn to spot scam emails at work. Find a course for that and start it. | The first lesson is open |
| 3 | Finish the first part (module) of the course, including its short check. Then close the browser, open it again and carry on. | You are back in the course where you left off |
| 4 | Your manager asks how far you are. Find out. | You can say how much you have finished |
| 5 | Someone shows you an AQS certificate. Check that it is real, using the number on your card. | The site shows whose certificate it is |
| 6 | You now teach at Larkfield Foods. Make a short course called "Tester", your number, and a subject you like. Give it one page to read and a quiz with two questions, then ask for it to be approved. | The course says it is waiting for approval |
| 7 | You now manage training (the person beside you signs in for you). Give the course from task 6 to the learner on your card, to finish by next Friday. Then find out whether they have started. | You can say whether they have started |

**After each task, tell us:** Did you do it alone? How easy was it, from 1 (very hard) to 5 (very easy)? What confused you or felt slow?

**At the end:** What would you change first? Would you trust this site for training at your own work, and why?

<div style="page-break-after: always"></div>

## Page 2: for the person running the test

**Who:** five to eight people who did not help build AQS. Include some who rarely use such sites, and let at least two use a phone for tasks 1 to 5.

**The rule for test data:** staging holds invented data only. Don't enter a tester's name or email address, and write down only "Tester 1", "Tester 2" and so on.

**The day before, for each tester**
1. Create an account with email and password: the name "ZZ Tester 1" and an address that reaches your own inbox (`yourname+aqs-tester1@...`). Open
   the confirmation link, then sign out. If it opens in another browser, the page asks you to sign in: the address is confirmed all the same.
   Don't create them all at once, because sign-up emails are limited per hour.
2. As the Organization Admin of Larkfield Foods, invite that address as a **Learner**. The email takes up to five minutes, and the invitation works for seven days.
3. Fill in the card: address, password, the ID of a certificate issued to ZZ Test Learner (never one with a real name), and the learner for task 7 (another test account in Larkfield
   Foods). Never put passwords in this repository, an email or a shared document.

**On the day**

| Before task | Do this |
|---|---|
| 1 | In the invitation email, copy the link's address (right-click; don't open it) and paste it into the tester's browser. That browser must be signed out. Don't use a private window: closing it in task 3 would sign the tester out |
| 6 | In Larkfield Foods, open Members and make the tester an Instructor. Ask the tester to reload the page |
| 7 | Approve the tester's course with your admin account. Then sign in with it on the tester's screen, stay beside them, and sign out afterwards |

**Watch for these.** The rehearsal of 26 December 2026 showed them as the likeliest stumbles:
- Task 2: searching "scam" finds nothing, because no course uses the word. "Email" and "phishing" work.
- Task 3: a lesson counts only after "Mark as done". Note anyone who goes on without pressing it.
- Task 3: the home page shows an example learner. Note anyone who takes it for their own progress.
- Task 5: note where the tester looks for the certificate check first.
- Task 6: each quiz question has its own Save button. Note anyone who forgets one; the page warns before they leave.
- Task 6: "Create quiz" comes before "Add question". Note anyone who stops there.
- Task 7: note where the tester looks for a way to assign the course. Assigning sends no email, so the learner only sees it after signing in.

Don't explain, point or name buttons. If the tester is stuck for three minutes, ask what they expected to find. Stop the task if they want to.
If you can, ask one tester to finish the whole course. Note the time and whether they can find their certificate, which can take 15 minutes to arrive.
This also tests our course times, which are estimates.

**Write down for each tester and task**

| Tester | Task | Alone, with help, or gave up | Minutes | Ease (1 to 5) | What happened, in their words |
|---|---|---|---|---|---|
| | | | | | |

**What counts as passing:** at least 8 in 10 testers finish **each** task alone. That is 4 of 5, 5 of 6, 6 of 7 or 7 of 8. A task below that is a
defect to fix and test again, even if everyone liked the site. Five to eight people show where the big problems are, not exact percentages.

**Afterwards:** archive the testers' courses and remove the test accounts from Larkfield Foods. Archiving can't be undone. Add the results to
`docs/implementation-record.md`, without names.
