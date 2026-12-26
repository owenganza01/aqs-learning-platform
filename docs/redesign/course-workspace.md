# Course workspace: research, decision and design (phase 4)

Started 26 December 2026. The owner asked for a proper redesign of complicated pages, based on research, that keeps every function; not a shorter
version of the old page. Design: Figma file "AQS — Complete Platform Redesign", page 12, screens J1 to J11.

## 1. What was wrong
| Problem | Where it showed |
|---|---|
| One page mixed four jobs: building content, describing the course, deciding who may take it, and approving it | Six cards under "Details", four under "Publish" |
| Writing happened in the narrowest part of the page | Menu, outline and card padding left about half the screen for the text |
| Up to four small buttons on every outline row | Arrows, rename and delete, always visible |
| Quizzes left the page | Authors lost the outline, and every question was open at once |
| Two save buttons for one description of the course | "Save details" and "Save facts" |
| No view of the result while writing | Only a separate preview page |
| A lesson could not move to another module | It had to be deleted and written again |

## 2. What was studied
Read on 26 December 2026. No code was copied: CourseLit and LearnHouse are AGPL-3.0.

| Source | What it shows | Used here |
|---|---|---|
| [NN/g, complex applications](https://www.nngroup.com/articles/complex-application-design/) | Let people move freely between steps; reduce clutter, not capability; show results while editing; keep supporting detail beside the main work | Four areas open in any order; live preview; side column |
| [NN/g, progressive disclosure](https://www.nngroup.com/articles/progressive-disclosure/) | Two levels at most. Step-by-step wizards fail when people alternate between steps | No wizard; rare actions behind one menu |
| [NN/g, data tables](https://www.nngroup.com/articles/data-tables/) | A window over a list hides what people compare it with | Quiz questions open in place |
| [Shopify, details template](https://shopify.dev/docs/api/app-home/latest/patterns/templates/details) | Editable content in the main column; status and summary in the side column; save and discard when something changed | Page structure and save bar |
| [Primer, saving](https://primer.style/ui-patterns/saving) | Save text explicitly; one save per form; never mix automatic and explicit saving; one open item at a time | One save bar for each area |
| [Primer, drag and drop](https://primer.style/accessibility/patterns/drag-and-drop), [WCAG 2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements) | Dragging always needs a click alternative, and moves are announced | Drag handle plus "Move" menu |
| [Carbon, forms](https://carbondesignsystem.com/patterns/forms-pattern/), [empty states](https://carbondesignsystem.com/patterns/empty-states-pattern/) | Short tasks in a dialog, longer ones on the page; an empty area offers one next action | Adding a lesson; the empty draft |
| [Teachable](https://support.teachable.com/en/articles/11682453-sections-and-lessons) | Drag within and between sections; one menu per item | Outline |
| [ThriveCart Academy](https://support.thrivecart.com/?p=30398) | Outline left, editor in the middle, settings right; a checklist before publishing | Page structure |
| [Moodle, activity chooser](https://docs.moodle.org/en/Activity_chooser) and [course page](https://docs.moodle.org/en/Course_homepage) | Choose the kind of item from described options; "Move" works without dragging | Adding a lesson; "Move to another module" |
| [Open edX Studio](https://docs.openedx.org/en/ulmo/community/release_notes/redwood/studio_facelift.html) | Scattered buttons became one menu for each item | Outline |

Not read: Thinkific (refused) and the Canvas guide (empty page). Nothing here relies on them.

## 3. Approaches compared
| Approach | For | Against | Decision |
|---|---|---|---|
| Keep the three tabs, restyle the cards | Least work | Leaves every problem in section 1 | No |
| A step-by-step wizard | Clear for a first course | Fails for people who go back and forth, which is how courses are written | No |
| A free block editor | Flexible | Lessons are plain text by design; a large dependency and a new content format | No |
| **A full-width workspace with four areas** | Room to write, one job at a time, everything reachable in any order | More to build | **Yes** |

## 4. The design
- **Full width.** The organization menu folds away behind its button, as it already does on phones. Nothing in it is lost.
- **Four areas:** Content, Course page, Access and people, Review and publish. The last one shows how many things are left to do.
- **Content:** outline, editor, and a side column that says what this lesson needs and holds its settings. Text can be written or previewed as learners see it.
- **Outline:** one line for each lesson with its kind and state. Drag to reorder, or use the item's menu: rename, move up, move down, move to another module, delete.
- **Quiz:** edited in the same place. Questions are one-line cards; one is open at a time. Settings are one sentence with "Change".
- **Course page:** every field learners see, in one form with one save, beside a live picture of the course card.
- **Access and people:** who can find the course and how they join, who may edit it, who takes it.
- **Review and publish:** where the course is (draft, in review, published), what is left with a way to each place, then one main action. Copying and archiving come last.
- **Saving:** one bar at the bottom of the editor when something changed: "Unsaved changes", Discard, Save.

## 5. Nothing may be lost
| Function | New place |
|---|---|
| Modules: add, rename, reorder, delete | Outline |
| Lessons: add, rename, reorder, delete; **new: move to another module** | Outline and editor |
| Reading text, video description, files, downloads on or off | Editor |
| Video: submit, pause, resume, withdraw, replace, captions and their confirmation | Editor, as numbered steps |
| Public preview of a reading: request, remove, approve | Side column; approval in Review and publish |
| Quiz settings, questions, answers, explanations, order | Editor |
| Title, summary, short line, subject, level, time, outcomes, cover image, course documents | Course page |
| Who can find it, how learners join, opening a published course, course staff, assigning | Access and people |
| Checklist, propose, withdraw, approve, decline with reason, corrections, copy, archive | Review and publish |
| Preview as learner, reasons why something is locked, protection of unsaved work, old addresses | Everywhere |

Who may do what does not change. The database still decides (D21).
