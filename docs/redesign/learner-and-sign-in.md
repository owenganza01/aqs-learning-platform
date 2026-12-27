# Learner and sign-in pages: research, decision and design

Started 27 December 2026, under D49. It covers course details, quizzes, completion, certificates (the learner's own and the public check), sign-in, sign-up, passwords and
invitations. Design: Figma file "AQS — Complete Platform Redesign", page 12, screens L1 to L8, M1 to M4 and N1 to N6, with phone versions of L1, L2, L5 and N1.

## 1. What was wrong
| Page | Problem |
|---|---|
| Course details | One layout served two jobs: deciding whether to take a course, and carrying on with it. A learner's next lesson was not where the page opened |
| Quiz | It started on question 1 without saying what to expect. Answers could not be looked over before an attempt was used. Result and review were one long page |
| Completion | It said the course was finished, but not what was learned or what to do next |
| Certificates | A list of rows. The certificate itself was only visible after downloading it, and sharing meant explaining an ID |
| Public check | The answer replaced or pushed away the form, and a link could not carry the ID |
| Sign-in and sign-up | "Welcome" as the title of a page for signing in; a password typed twice; rules shown only as one sentence; no way to get a lost confirmation email again |
| Invitation | It did not say what the role lets someone do, or which account is accepting |

## 2. What was studied
Read on 27 December 2026. No code was copied.

| Source | What it shows | Used here |
|---|---|---|
| [GOV.UK](https://design-system.service.gov.uk/patterns/check-answers/) and [NHS](https://service-manual.nhs.uk/design-system/patterns/check-answers), check answers | A page listing every answer with a way to change each one, before sending | "Check your answers" |
| [GOV.UK, question pages](https://design-system.service.gov.uk/patterns/question-pages/) | One question on a page, with the question as the heading | Quiz questions |
| [Moodle, using a quiz](https://docs.moodle.org/501/en/Using_Quiz) | Attempts and grading shown before starting; a summary before submitting; review afterwards | Quiz start, check and review |
| [NN/g, confirmation dialogs](https://www.nngroup.com/articles/confirmation-dialog/) | Ask only when something cannot be undone, and name the consequence | Only unanswered questions raise a dialog |
| [edX](https://www.edx.org/learn/python/harvard-university-cs50-s-introduction-to-programming-with-python), [Coursera](https://www.coursera.org/learn/machine-learning), [OpenLearn](https://www.open.edu/openlearn/money-business/managing-my-money/content-section-overview) | Facts and the main action beside what the course teaches and contains | Course details for visitors |
| [NN/g, accordions](https://www.nngroup.com/articles/accordions-on-desktop/) | Let several sections be open, and offer to open all | Course outline |
| [Accredible](https://www.accredible.com/guides/build-your-learner-facing-digital-credential-page) | Show the credential, who issued it and how to verify it on one page | Certificate page and public check |
| [NN/g, peak-end rule](https://www.nngroup.com/articles/peak-end-rule/) | People remember how something ends | Completion |
| [web.dev, sign-in](https://web.dev/articles/sign-in-form-best-practices) and [sign-up](https://web.dev/articles/sign-up-form-best-practices) forms | Name the page for its job; do not ask for a password twice; let people see it | Sign-in and sign-up |
| [GOV.UK, passwords](https://design-system.service.gov.uk/patterns/passwords/), [password input](https://design-system.service.gov.uk/components/password-input/), [NN/g, password creation](https://www.nngroup.com/articles/password-creation/) | Show the rules before and while typing | Rules ticked as they are met |
| [GOV.UK, confirm an email address](https://design-system.service.gov.uk/patterns/confirm-an-email-address/) | Offer to send the message again and to correct the address | "Check your email" |
| [OWASP, forgotten password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) | Same answer whether or not the account exists | Kept as it was |
| [Primer, forms](https://primer.style/ui-patterns/forms/overview) | One column, one main action | All forms |

Sources disagree on typing a new password twice: OWASP asks for it on a reset, web.dev advises against it. AQS asks once, because the eye button shows what was typed and a mistake
is repaired with "Forgot your password?".

Not read: FutureLearn, and the help pages of Coursera, Canvas and Credly. Nothing here relies on them.

## 3. Approaches compared
| Question | Options | Decision |
|---|---|---|
| Course details | One page for everyone; two separate pages; **one address with a view for deciding and a view for continuing** | The third: links keep working and each person sees their own job |
| Quiz | All questions on one page; **one at a time with a check page**; a navigator with flags and a timer | The second. Quizzes are short and untimed, so flags and a navigator would add controls without need |
| Quiz answers half done | Save them on the server; **keep them on the page and warn before leaving** | The second, as before. Saving would need a database change nobody has asked for |
| Certificate sharing | Buttons for social networks; **a link that opens the check with the ID filled in** | The second. It works anywhere, and no other service is involved |
| New password | Twice; **once, with an eye button and live rules** | The second |

## 4. The design
- **Course details, visitor:** what the course teaches and contains, with a panel of facts and one action beside it.
- **Course details, learner:** progress, when it is due and the next lesson first. The outline opens at that lesson. "Expand all" and "Collapse all". An archived course can be read, and says
  that new progress is not recorded.
- **Quiz:** start (questions, pass mark, attempts left, when answers are shown), one question at a time, "Check your answers", result, review. After a failed try the result names lessons worth
  another look. The review can show only the questions to look at. Each step moves the keyboard and screen reader to its heading.
- **Completion:** what was completed and when, what the learner can now do, the certificate, and three ways on.
- **Certificates:** each is shown as a sheet. Its page offers the download, a link to share and the ID to copy.
- **Public check:** the answer appears beside the form. A shared link checks itself.
- **Sign-in family:** the title says what the page does. Beside it is what the person gets, or how the next steps work.
- **Check your email:** send it again after a minute, or use a different address without typing everything again.
- **Invitation:** the organization, the role, what the role can do, which account is accepting, and until when.

## 5. Nothing may be lost
| Function | New place |
|---|---|
| Enroll, preview lessons, course documents, instructors, who it is for | Course details, visitor view |
| Continue, progress, due date, assigned or self-enrolled, outline with finished lessons, documents | Course details, learner view |
| Pass mark, attempts, retake rules, when answers are shown | Quiz start and result |
| Warning about unanswered questions, warning before leaving, one submission per attempt | Check page and dialogs |
| Correct answers and explanations, only when the server allows | Review |
| Certificate being prepared, could not be created, download, ID | Completion and certificate pages |
| Name withheld on a closed account | Public check |
| Google, email and password, forgotten password, return to the page someone came from | Sign-in and sign-up |
| Same message for unknown addresses, expired links, links opened in another browser | Password pages |
| Accept, use a different account, wrong account, which sign-in each role needs | Invitation |
| Terms and privacy notice | Every sign-in page, wording unchanged |

**Removed on purpose:** the "Confirm password" box on sign-up and on the new-password page.

Who may do what does not change, and there is no database change. The server still grades quizzes and decides when answers are shown (D21).
