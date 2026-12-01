# Q-8: static accessibility check, 1 December 2026

Prepared by Claude for Franco and Owen. **Static check only.** It reads the code; it does not render pages,
so it is not the Q-8 pass on the frozen version (that needs a browser and the release candidate, P9).

**What was checked:** every `.tsx` file in `src/` (137 files) of all prepared branches merged together
(PR-1 to PR-6, `be/q9-recovered`, `be/p7-d33-r1`, `fe/p7-password-reset`, `fe/stale-set-lesson-youtube`,
`fe/a12-copy-edits`, `be/a10-course-documents`, `fe/a10-course-documents`), with `eslint-plugin-jsx-a11y`
(recommended rules), installed in a scratch folder only. The project's own lint set-up is unchanged.

**Result:** 22 findings in 14 files. One is a real defect and is fixed on this branch; the others were
checked one by one and are intended or are false alarms.

| Finding | Where | Verdict |
| --- | --- | --- |
| `aria-invalid` on each radio (the radio role does not support it) | `RequestWorkspacePage.tsx` (domain question) | **Fixed here:** moved to the group (`role="radiogroup"`, named by the legend). |
| Video without a `<track>` | `VideoPlayer.tsx`, `LiveVideoReviewDetail.tsx` | False alarm: both add a captions track whenever captions exist. |
| Explicit `row`, `rowgroup`, `cell` roles | `Table.tsx`, `LegalPage.tsx` | Intended: responsive tables change `display`, which removes table semantics in some browsers; the roles keep them. |
| `tabIndex={0}` on a scrollable table region | `LegalPage.tsx` | Intended: keyboard users must be able to scroll a scrollable region (WCAG 2.1.1). |
| Key handler on `<dialog>` | `LessonSheet.tsx` | Intended: the focus trap of a modal dialog. |
| `autoFocus` (9 places) | sign-in, sign-up, password pages, dialogs, instructor search | Reviewed: each moves focus to the first field of a page or dialog whose only purpose is that field, and nothing above it is skipped. Franco may remove any he prefers; it is not a WCAG failure. |

**Not covered by a static check:** colour contrast in context, focus order, screen-reader announcements,
zoom and reflow. These stay in the Q-8 browser pass.

## Addendum, 1 December 2026 (later): new A10 screens

Same static check (scratch copy of `eslint-plugin-jsx-a11y`, recommended rules) on the files added or
changed later on `fe/a10-course-documents` (`6199efe`, `1f0ddc5`): `CourseDocumentsPanel.tsx`,
`learner/Attachments.tsx`, `LiveCourseDetail.tsx`, `LiveLessonPage.tsx`, `LessonPanel.tsx`,
`LiveCourseEditor.tsx`. **Result: 0 findings in 6 files.** The password pages on `fe/p7-password-reset`
show only the `autoFocus` finding reviewed above. Still static only: no browser was run.
