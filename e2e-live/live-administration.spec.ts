import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { settleAnimations } from '../e2e/settle-animations.js'
import { COURSE, mockSupabase, sessionTables, signIn, USER } from './mock-supabase.js'

// Administration redesign (26 December 2026; Figma page 12, K1 to K11): every page at three widths, and what the
// new layouts promise. The journeys through these pages are in live-org-workspace, live-certificates,
// live-admin-workflows, live-onboarding and live-video-review. Mocked API, synthetic data only.

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'Larkfield Foods', slug: 'larkfield', status: 'active' }
const person = (n: number, name: string, roles: string[]) => ({ user_id: 'u' + n, full_name: name, email: name.toLowerCase().replace(' ', '.') + '@example.test', roles, member_since: '2026-1' + (n % 3) + '-0' + ((n % 8) + 1) + 'T00:00:00Z' })
const PEOPLE = [{ ...person(1, 'Ada Learner', ['org_admin']), user_id: USER.id }, person(2, 'Grace Uwase', ['instructor', 'learner']), person(3, 'Daniel Mugisha', ['learner']), person(4, 'Claire Ingabire', ['learner']), person(5, 'Eric Habimana', ['learner']), person(6, 'Sandrine Mutoni', ['instructor']), person(7, 'Patrick Nshuti', ['learner'])]
const inv = (id: string, email: string, role: string, status = 'pending', expires = '2027-01-02T00:00:00Z') => ({ id, org_id: ORG.id, email, role, status, created_at: '2026-12-24T00:00:00Z', expires_at: expires, accepted_at: status === 'accepted' ? '2026-12-25T00:00:00Z' : null })
const INV = [inv('i1', 'jean.bosco@example.test', 'learner'), inv('i2', 'alice.umutoni@example.test', 'instructor'), inv('i3', 'old.invite@example.test', 'learner', 'pending', '2026-12-01T00:00:00Z'), inv('i4', 'sam.k@example.test', 'org_admin'), inv('i5', 'accepted@example.test', 'learner', 'accepted')]
const D = (id: string, domain: string, o = {}) => ({ id, org_id: ORG.id, domain, verified_at: null, admission_enabled: false, admission_paused: false, last_checked_at: null, last_check_outcome: null, txt_name: '_aqs-verification.' + domain, txt_value: 'aqs-verification=7f3c2a91b0', created_at: '2026-12-01T00:00:00Z', ...o })
const DOMAINS = [D('d1', 'larkfield.example', { verified_at: '2026-12-02T00:00:00Z', admission_enabled: true, last_checked_at: '2026-12-20T00:00:00Z' }), D('d2', 'larkfield-foods.example')]
const PLACE = { x: 0.5, y: 0.45, size: 32, align: 'center', color: '#111827', max_width: 0.8, font: 'serif-bold' }
const PL = { participant_name: PLACE, course_title: { ...PLACE, y: 0.56, size: 18 }, organization_name: { ...PLACE, y: 0.65, size: 14 }, completion_date: { ...PLACE, x: 0.3, y: 0.8, size: 12, max_width: 0.3 }, certificate_id: { ...PLACE, x: 0.7, y: 0.8, size: 12, max_width: 0.3 } }
const T = (id: string, name: string, active: boolean, kind = 'png') => ({ id, name, kind, page_width: 842, page_height: 595, placements: PL, date_locale: 'en-GB', is_active: active, issued: active ? 12 : 0, issued_count: active ? 12 : 0, created_at: '2026-12-01T00:00:00Z' })
const CERT = (n: number, name: string) => ({ id: 'c' + n, code: 'K7QM-3XPA-9RTD-W2H' + n, participant_name: name, course_id: COURSE.id, course_title: n % 2 ? 'Workplace Safety Essentials' : 'Customer Service Basics', completed_at: '2026-12-2' + n + 'T10:00:00Z', status: 'emailed', attempts: 1, emailed_at: '2026-12-2' + n + 'T10:05:00Z' })
const L = (n: number, name: string, done: number, o = {}) => ({ user_id: 'l' + n, display_name: name, source: n % 2 ? 'assigned' : 'self', status: 'active', enrolled_at: '2026-12-01T00:00:00Z', due_at: n % 2 ? '2027-01-20T00:00:00Z' : null, completed_at: null, lessons_completed: done, lessons_total: 8, ...o })
const REQ = { id: '00000000-0000-4000-8000-00000000f001', reference: 'REQ-F001AB', organization_name: 'Karisimbi Coffee', organization_type: 'company', country: 'Rwanda', website: 'https://karisimbi.example', contact_name: 'Alice Mukamana', contact_role: 'People Manager', contact_email: 'alice@karisimbi.example', contact_phone: '+250 700 000 000', learner_range: '50-200', training_needs: 'Food safety and customer service for our cafés.', status: 'in_review', submitted_at: '2026-12-22T08:00:00Z', org_id: null, organization_description: 'A family-owned coffee roaster with six cafés.', address: 'KG 11 Ave, Kigali', representative_name: 'Jean Claude Niyonzima', representative_title: 'Managing Director', terms_accepted_at: '2026-12-22T08:00:00Z', terms_version: '2026-11', wants_domain_admission: true, email_domain: 'karisimbi.example', proposed_admin_emails: ['alice@karisimbi.example', 'eric@karisimbi.example'], proposed_admins: [{ name: 'Alice Mukamana', email: 'alice@karisimbi.example' }, { name: 'Eric Habimana', email: 'eric@karisimbi.example' }], review_started_by_name: 'Kevin John', review_started_at: '2026-12-23T09:00:00Z', decided_by_name: null, decided_at: null, decision_note: null, applicant_reason: null }
const SUB = '00000000-0000-4000-8000-00000000aa01'
const VID = (status: string) => ({ submission: { id: SUB, course_id: COURSE.id, lesson_id: 'l1', version: 2, status, file_name: 'incident-reporting.mp4', content_type: 'video/mp4', size_bytes: 88000000, spoken_language: 'en', caption_source: 'file', caption_path: 'x', submitted_at: '2026-12-24T08:00:00Z', youtube_id: null, is_master: false, submitted_by: 'other', content_reviewer_id: null, non_sensitive_attested: true, technical_check: null, requirements_confirmed: { schema: 'aqs.video_requirements.v1', format_and_size: true, spoken_language_stated: true, captions_plan: true, audio_intelligible: true, content_matches_lesson: true, no_third_party_personal_data: true, rights_cleared: true, non_sensitive: true, no_external_advertising: true, note: 'Recorded in our training room.' } }, publication_confirmations: null, course: { id: COURSE.id, title: 'Workplace Safety Essentials', owner_type: 'organization', status: 'draft', visibility: 'public' }, lesson: { id: 'l1', title: 'How to report an incident' }, lookup_mode: 'blocking', history: [{ id: SUB, version: 2, status, submitted_at: '2026-12-24T08:00:00Z', content_decided_at: null, content_decision_reason: null, youtube_id: null, is_master: false }, { id: 's1', version: 1, status: 'changes_requested', submitted_at: '2026-12-20T08:00:00Z', content_decided_at: null, content_decision_reason: 'The audio is too quiet in the second half.', youtube_id: null, is_master: false }], reattachments: [] })
const quizCourse = { ...COURSE, title: 'Workplace Safety Essentials', org_id: ORG.id, owner_type: 'organization', status: 'published', course_staff: [{ user_id: USER.id }], course_modules: [{ position: 0, lessons: [{ id: 'q', title: 'Check your understanding', position: 0, quizzes: [{ id: 'q1' }] }, { id: 'r', title: 'Final quiz', position: 1, quizzes: [{ id: 'q2' }] }] }] }
async function setup(page: Page, admin: boolean, vid = 'in_review') {
  await signIn(page)
  await page.route('https://files.example.test/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="842" height="595"><rect width="842" height="595" fill="#fffdf5"/><rect x="20" y="20" width="802" height="555" fill="none" stroke="#a8842c" stroke-width="6"/><text x="421" y="150" text-anchor="middle" font-size="40" font-family="serif" fill="#0f2747">Certificate of Completion</text></svg>' }))
  await mockSupabase(page, {
    tables: { ...sessionTables(admin ? [] : [{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'org_admin' }, { role: 'instructor' }], organizations: ORG }]), ...(admin ? { platform_admins: () => ({ json: [{ user_id: USER.id }] }), organization_memberships: () => ({ json: [{ user_id: 'a1', created_at: '2026-12-02T00:00:00Z', membership_roles: [{ role: 'org_admin' }] }] }) } : {}), organizations: () => ({ json: [{ ...ORG, created_at: '2026-12-01T00:00:00Z', activated_at: '2026-12-02T00:00:00Z', suspended_at: null }] }), invitations: () => ({ json: admin ? [INV[3]] : INV }), courses: () => ({ json: [quizCourse] }), enrollments: () => ({ json: [] }) },
    rpc: {
      organization_members: () => ({ json: PEOPLE }), organization_suspended_members: () => ({ json: [{ ...person(9, 'Olive Keza', ['learner']), suspended_since: '2026-12-10T00:00:00Z' }] }), organization_domains: () => ({ json: DOMAINS }), invitation_email_status: () => ({ json: [{ invitation_id: 'i1', email_status: 'delivered', updated_at: '2026-12-24T00:00:00Z' }, { invitation_id: 'i2', email_status: 'bounced', updated_at: '2026-12-24T00:00:00Z' }] }),
      certificate_templates: () => ({ json: [T('t1', 'Standard certificate 2026', true), T('t2', 'Leadership programme', false, 'pdf')] }), org_certificates: () => ({ json: [CERT(1, 'Daniel Mugisha'), CERT(2, 'Claire Ingabire'), CERT(3, 'Eric Habimana')] }),
      course_people: () => ({ json: [] }), course_learners: () => ({ json: [L(1, 'Daniel Mugisha', 5), L(2, 'Claire Ingabire', 0), L(3, 'Eric Habimana', 2, { due_at: '2026-12-20T00:00:00Z' }), L(4, 'Patrick Nshuti', 8, { status: 'completed', completed_at: '2026-12-22T00:00:00Z' })] }), quiz_results: () => ({ json: [{ user_id: 'l1', display_name: 'Daniel Mugisha', attempts: 2, best_score: 85, passed: true, last_submitted_at: '2026-12-22T00:00:00Z' }, { user_id: 'l3', display_name: 'Eric Habimana', attempts: 1, best_score: 40, passed: false, last_submitted_at: '2026-12-20T00:00:00Z' }] }),
      platform_report: () => ({ json: [{ org_id: ORG.id, org_name: ORG.name, org_status: 'active', created_at: '2026-12-01T00:00:00Z', activated_at: '2026-12-02T00:00:00Z', active_org_admins: 1, active_instructors: 2, active_learners: 40, pending_org_admin_invites: 1, pending_instructor_invites: 1, pending_learner_invites: 3, courses_draft: 1, courses_published: 4, courses_archived: 0 }] }), organization_profile: () => ({ json: [{ org_id: ORG.id, organization_type: 'company', country: 'Rwanda', website: 'https://larkfield.example', contact_name: 'Grace Uwase', contact_email: 'grace@larkfield.example' }] }), organization_origin_request: () => ({ json: [{ request_id: 'r', reference: 'REQ-00A1', proposed_admin_emails: ['sam.k@example.test', 'grace@larkfield.example'] }] }),
      organization_request_detail: () => ({ json: [REQ] }), organization_request_history: () => ({ json: [{ occurred_at: '2026-12-22T08:00:00Z', event: 'submitted', from_status: null, to_status: 'new', actor_name: null, note: null }, { occurred_at: '2026-12-23T09:00:00Z', event: 'review_started', from_status: 'new', to_status: 'in_review', actor_name: 'Kevin John', note: null }] }), organization_request_documents: () => ({ json: [{ id: 'dd1', file_name: 'registration-certificate.pdf', content_type: 'application/pdf', size_bytes: 240000, uploaded_at: '2026-12-22T08:00:00Z' }] }),
      video_submission_detail: () => ({ json: VID(vid) }), video_upload_status: () => ({ json: [] }),
    },
    functions: { 'certificate-url': () => ({ json: { url: 'https://files.example.test/a.svg', expiresAt: '2099-01-01T00:00:00Z' } }) },
  })
}
const PAGES: Array<[string, boolean, string, ((p: Page) => Promise<void>)?, string?]> = [
  ['people: members', false, '/o/larkfield/manage/members'],
  ['people: invitations', false, '/o/larkfield/manage/members?tab=invitations'],
  ['people: email domains', false, '/o/larkfield/manage/members?tab=domains'],
  ['people: inviting', false, '/o/larkfield/manage/members?invite'],
  ['certificates: issued', false, '/o/larkfield/manage/certificates'],
  ['certificates: designs', false, '/o/larkfield/manage/certificates?tab=designs'],
  ['certificates: one design', false, '/o/larkfield/manage/certificates/t1'],
  ['workspace request, approving', true, '/admin/requests/' + REQ.id, async (p) => { await p.getByRole('radio', { name: 'Approve' }).check() }],
  ['organization: overview', true, '/admin/organizations/' + ORG.id],
  ['organization: people', true, '/admin/organizations/' + ORG.id + '?tab=people'],
  ['organization: details', true, '/admin/organizations/' + ORG.id + '?tab=details'],
  ['organization: email domains', true, '/admin/organizations/' + ORG.id + '?tab=domains'],
  ['video review, approving', true, '/admin/video-reviews/' + SUB, async (p) => { await p.getByRole('radio', { name: /^Approve/ }).check() }],
  ['video review, YouTube', true, '/admin/video-reviews/' + SUB, undefined, 'approved_for_publication'],
  ['learners: progress', false, '/o/larkfield/teach/learners'],
  ['learners: quiz results', false, '/o/larkfield/teach/learners?tab=results'],
]
for (const [name, admin, path, act, vid] of PAGES) {
  test(`${name}: no axe violations and no sideways scrolling at 1440, 820 and 390 px`, async ({ page }) => {
    await setup(page, admin, vid)
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page.waitForLoadState('networkidle')
      if (act) await act(page)
      await settleAnimations(page)
      const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
      // WCAG 2.5.8, "equivalent": on a phone the details drawn on the certificate are as small and close as they print.
      // Each can also be chosen from the full-size list under it (checked below), so only those are left out of this rule.
      const real = violations
        .map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')).filter((t) => !(v.id === 'target-size' && /_box_/.test(t))) }))
        .filter((v) => v.nodes.length > 0)
      expect(real.map((v) => `${width} px, ${v.id}: ${v.nodes.join(', ')}`)).toEqual([])
      if (name === 'certificates: one design') {
        const list = page.getByRole('region', { name: 'Details on the certificate' })
        await expect(list.getByRole('button', { name: 'Course title' })).toBeVisible()
        expect((await list.getByRole('button', { name: 'Course title' }).boundingBox())!.height).toBeGreaterThanOrEqual(24)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${width} px`).toBeLessThanOrEqual(0)
    }
  })
}

test('learners: the list is narrowed by state and name, and the chosen tab stays after a reload', async ({ page }) => {
  await setup(page, false)
  await page.goto('/o/larkfield/teach/learners')
  await expect(page.getByText('4 learners. 1 completed. 1 overdue.')).toBeVisible()
  const table = page.getByRole('table')
  await page.getByLabel('Show', { exact: true }).selectOption({ label: 'Overdue (1)' })
  await expect(table.getByText('Eric Habimana')).toBeVisible()
  await expect(table.getByText('Daniel Mugisha')).toHaveCount(0)
  await page.getByLabel('Show', { exact: true }).selectOption({ index: 0 })
  await page.getByLabel('Search by name').fill('claire')
  await expect(table.getByText('Claire Ingabire')).toBeVisible()
  await expect(table.getByText('Eric Habimana')).toHaveCount(0)
  await page.getByRole('tab', { name: /^Quiz results/ }).click()
  await page.reload()
  await expect(page.getByRole('tab', { name: /^Quiz results/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: 'Quiz results 2 quizzes', exact: true })).toBeVisible()
  await expect(page.getByRole('table').getByText('85%')).toBeVisible()
})

// Audit of 30 December 2026: an archived course cannot be finished, so nobody is late with it.
test('learners: nobody is overdue in an archived course', async ({ page }) => {
  await setup(page, false)
  await page.route('**/rest/v1/courses?**', (route) => (route.request().method() === 'GET' ? route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: [{ ...quizCourse, status: 'archived' }] }) : route.fallback()))
  await page.goto('/o/larkfield/teach/learners')
  await expect(page.getByText('4 learners. 1 completed.', { exact: true })).toBeVisible()
  const table = page.getByRole('table')
  await expect(table.getByText('Eric Habimana')).toBeVisible()
  await expect(table.getByText(/overdue/i)).toHaveCount(0)
  await expect(page.getByLabel('Show', { exact: true }).getByRole('option', { name: 'Overdue (0)' })).toHaveCount(1)
})

// The list of courses is remembered between pages, so it can still say "published" for a moment after the course was archived.
test('learners: "overdue" goes away when the course was archived while another page was open', async ({ page }) => {
  await setup(page, false)
  let status = 'published'
  let answer: Promise<void> = Promise.resolve()
  await page.route('**/rest/v1/courses?**', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    // Only the list waits; the request for the quizzes of one course does not.
    if (new URL(route.request().url()).searchParams.has('org_id')) await answer
    return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: [{ ...quizCourse, status }] })
  })
  let loads = 0
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/rpc/course_learners')) loads++ })
  await page.goto('/o/larkfield/teach/learners')
  await expect(page.getByText('4 learners. 1 completed. 1 overdue.')).toBeVisible()
  const perVisit = loads
  await page.getByRole('navigation').getByRole('link', { name: 'Courses', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Courses' })).toBeVisible()
  // Meanwhile the course is archived; the refreshed list arrives after the learners do.
  status = 'archived'
  let arrive = () => {}
  answer = new Promise((resolve) => { arrive = resolve })
  await page.goBack()
  await expect(page.getByText('4 learners. 1 completed. 1 overdue.')).toBeVisible()
  expect(loads, 'nothing is loaded twice while the course is the same').toBe(perVisit * 2)
  arrive()
  await expect(page.getByLabel('Course', { exact: true })).toContainText('(archived)')
  await expect(page.getByText('4 learners. 1 completed.', { exact: true })).toBeVisible()
  await expect(page.getByRole('table').getByText(/overdue/i)).toHaveCount(0)
})

// Found on staging, 26 December 2026: screen readers heard "1 quizzes".
test('one quiz is counted as one quiz', async ({ page }) => {
  await setup(page, false)
  const one = { ...quizCourse, course_modules: [{ position: 0, lessons: quizCourse.course_modules[0].lessons.slice(1) }] }
  await page.route('**/rest/v1/courses?**', (route) => (route.request().method() === 'GET' ? route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: [one] }) : route.fallback()))
  await page.goto('/o/larkfield/teach/learners')
  await expect(page.getByRole('tab', { name: 'Quiz results 1 quiz', exact: true })).toBeVisible()
})

test('on a phone a member’s menu is in the card’s corner, and opening it by touch keeps it open', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await setup(page, false)
  await page.goto('/o/larkfield/manage/members')
  const button = page.getByRole('button', { name: 'Actions for Patrick Nshuti' })
  const card = page.getByRole('row').filter({ hasText: 'Patrick Nshuti' })
  const [b, c] = [await button.boundingBox(), await card.boundingBox()]
  expect(b!.y - c!.y).toBeLessThan(24)
  expect(c!.x + c!.width - (b!.x + b!.width)).toBeLessThan(24)
  await button.click()
  await page.waitForTimeout(300)
  await expect(page.getByRole('menu', { name: 'Actions for Patrick Nshuti' })).toBeVisible()
  // Moving the page away from it closes it.
  await page.evaluate(() => window.scrollBy(0, -200))
  await expect(page.getByRole('menu')).toHaveCount(0)
})

for (const [name, path, choice, submit] of [
  ['a workspace request', `/admin/requests/${REQ.id}`, 'Approve', 'Approve and activate'],
  ['a video', `/admin/video-reviews/${SUB}`, /^Approve/, 'Approve the video'],
] as const) {
  test(`deciding about ${name}: the button that decides is in view on a laptop, without scrolling`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 720 })
    await setup(page, true)
    await page.goto(path)
    await page.getByRole('radio', { name: choice }).check()
    await expect(page.getByRole('button', { name: submit })).toBeInViewport({ ratio: 1 })
  })
}
