# Administration: research, decision and design (phase 5)

Started 26 December 2026. The owner asked for a proper redesign of complicated pages, based on research, that keeps every function. Design: Figma file
"AQS — Complete Platform Redesign", page 12, screens K1 to K14 (K12 to K14 are the phone versions). Course building is in `course-workspace.md`.

## 1. What was wrong
| Page | Problem |
|---|---|
| Members, and Invitations and domains | One job, who belongs here, split over two menu items. The second page began with a form, and mixed people with DNS records |
| Members, each row | Up to four buttons on every row, "Suspend" and "Remove" as prominent as the rest |
| Certificates | The upload form came first, even with a design in use. Placing the details happened in a panel inside the list |
| Organization page (AQS) | Eight cards in one long column. Suspending stood beside everyday actions |
| Workspace request | Three decision forms open at the same time, under everything the applicant sent |
| Video review | Two "gates" of forms, far from the video they are about |
| Learners | Progress and the results of every quiz in one long column; no way to see only those who are late |

## 2. What was studied
Read on 26 December 2026. No code was copied and no dependency was added.

| Source | What it shows | Used here |
|---|---|---|
| [Slack](https://slack.com/help/articles/360060363633-Manage-pending-invitations-and-invite-links-for-your-workspace), [GitHub](https://docs.github.com/en/organizations/managing-membership-in-your-organization/inviting-users-to-join-your-organization) | Pending invitations have their own view, with when they expire and one action per row | Members, Invitations and Email domains are three views of one page |
| [Carbon, data table](https://carbondesignsystem.com/components/data-table/usage/) | One or two row actions stay visible, more go behind a menu; actions on the whole list sit above it | Member menu; "Send again" and "Revoke" visible |
| [NN/g, data tables](https://www.nngroup.com/articles/data-tables/) | The first column names the row; active filters stay visible | Every list; the filter says how many it holds |
| [Primer, action menu](https://primer.style/product/components/action-menu/guidelines/) | Short labels; an unavailable action stays and says why; destructive ones last | The shared menu |
| [Primer, saving](https://primer.style/ui-patterns/saving) | Save text explicitly, one save per form | Organization details; certificate design |
| [Google Workspace, verify a domain](https://knowledge.workspace.google.com/admin/domains/verify-your-domain-for-google-workspace) | The domain's state, then the DNS record to publish | Email domains |
| [GOV.UK summary list](https://design-system.service.gov.uk/components/summary-list/), [check answers](https://design-system.service.gov.uk/patterns/check-answers/), [task list](https://design-system.service.gov.uk/components/task-list/) | Facts as names and values; steps with their state | What an applicant or instructor sent; the steps to YouTube |
| [Certifier](https://support.certifier.io/en/collections/12002837-designs) | Designs are kept apart from certificates issued, and edited on their own page | Certificates: Issued, Designs, one page for each design |

Not read: Accredible and Polaris (refused). Nothing here relies on them.

## 3. Approaches compared
| Question | Approaches | Decision |
|---|---|---|
| People | Keep two pages and restyle them; one long page; **one page with three views** | Three views: one place to look, one job on screen |
| Actions on a member | Buttons on each row; checkboxes with bulk actions; **one menu** | A menu. Bulk suspending or removing isn't needed yet, and a mistake there is costly |
| Deciding on a request or a video | Forms under the evidence; a dialog; **a panel beside the evidence** | A panel: a dialog would cover what the decision is about |
| Placing details on a certificate | Numbers in a form; a drawing library; **drag, arrow keys or exact numbers on the design itself** | Already worked without a library; it now has a page of its own |

## 4. The design
- **People:** Members, Invitations, Email domains. "Invite people" is always there and takes several addresses at once.
- **Certificates:** what was issued first, with search and course filter; designs as pictures, the one in use marked; a full-width page to place the details and try a finished example.
- **Organization page (AQS):** Overview, People, Email domains, Details. A draft shows the two steps left before it opens. Suspending is behind "More actions".
- **Reviewing a request or a video:** what was sent on the left, one decision on the right. Choosing a decision opens only its fields, and the deciding button stays in view.
- **Learners:** choose a course, then Progress or Quiz results; show only those overdue, not started, in progress or finished.
- **Phones:** lists become cards, a member's menu sits in the card's corner, and a decision follows what it is about.

## 5. Nothing may be lost
| Function | New place |
|---|---|
| Members: list, search, role filter, change roles, suspend, lift, remove, counts of former members | People, Members |
| Invitations: send, resend, revoke, email status, one-time links where email isn't set up | People, Invitations; "Invite people" |
| Domains: state, pause, resume; for AQS: add, check, turn joining on or off, remove | People, Email domains; organization page |
| Certificates issued: search, download, status | Certificates, Issued |
| Designs: upload, name, placement, signatory line, date format, page size, preview, use, stop using | Certificates, Designs, and each design's page |
| Organization page: status, activate, suspend, reactivate, counts, admins without names (Q-L11-2), invitations, people named in the request, name, profile | Its four views |
| Request: everything the applicant sent, domain signal, documents, history, start and resume review, approve, ask, decline, both notes | Request page |
| Video: preview, declaration, versions, content decision, download, transfer and retry, technical check, seven confirmations with notes, adding, replacing | Video review page |
| Learners: progress, due date, overdue, quiz results for each quiz, assigning | Learners |
| Old addresses, protection of unsaved work, confirmations before anything serious | Everywhere |

New, and part of doing these jobs: several invitations at once, filters by status and learner state, the closest page size chosen from an uploaded picture.
Who may do what does not change, and there is no database change. The database still decides (D21).

## 6. Differences from the Figma screens
- Toolbar fields have visible labels, where K1 shows some as placeholders: a placeholder disappears when someone types.
- The number of rows is under each list ("Showing 1–4 of 4"), not in the toolbar.
- On a phone the details drawn on a certificate are closer together than a finger. The list under it chooses the same detail at full size (WCAG 2.5.8, equivalent control).
