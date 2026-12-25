import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn } from './mock-supabase.js'

/*
 * Found on staging, 24 December 2026: a course finished at 23:19 UTC had "24 December" on its certificate and
 * "25 Dec" on the learner's pages, because Rwanda is two hours ahead. Every page now shows the certificate's day
 * (UTC). Mocked API; synthetic data only.
 */
const FINISHED = '2026-12-24T23:19:06Z'
const DAY = '24 Dec 2026'
const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ZZ Training Co', slug: 'abc', status: 'active' }
const CERT = { id: '00000000-0000-4000-8000-00000000ce01', code: 'K7QM-3XPA-9RTD-W2HF', course_id: COURSE.id, course_title: COURSE.title, organization_name: ORG.name, completed_at: FINISHED, status: 'emailed', generated_at: FINISHED }
const member = (role: string) => sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: role.split('+').map((r) => ({ role: r })), organizations: ORG }])

async function open(page: Page, path: string, role = 'learner') {
  await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...member(role),
      courses: () => ({ json: [{ ...COURSE, org_id: ORG.id, owner_type: 'organization', status: 'published', ...(role.includes('instructor') ? { course_modules: [], course_staff: [] } : {}) }] }),
      course_instructor_names: () => ({ json: [] }),
      enrollments: () => ({ json: [{ id: 'e1', course_id: COURSE.id, status: 'completed', source: 'assigned', enrolled_at: '2026-12-01T00:00:00Z', due_at: null, completed_at: FINISHED }] }),
      lesson_progress: () => ({ json: [] }),
      quizzes: () => ({ json: [] }),
    },
    rpc: {
      my_certificates: () => ({ json: [CERT] }),
      my_enrolled_course_titles: () => ({ json: [] }),
      claim_domain_membership: () => ({ json: { status: 'not_eligible' } }),
      course_people: () => ({ json: [] }),
      certificate_templates: () => ({ json: [] }),
      org_certificates: () => ({ json: [{ ...CERT, participant_name: 'ZZ Lea One', attempts: 1, emailed_at: FINISHED }] }),
      course_learners: () => ({ json: [{ user_id: 'u1', display_name: 'ZZ Lea One', source: 'assigned', status: 'completed', enrolled_at: '2026-12-01T00:00:00Z', due_at: null, completed_at: FINISHED, lessons_completed: 2, lessons_total: 2 }] }),
    },
  })
  await page.goto(path)
}

test.describe('in Rwanda, two hours ahead of UTC', () => {
  test.use({ timezoneId: 'Africa/Kigali' })
  for (const [name, path, role] of [
    ['completion page', `/learn/courses/${COURSE.id}/complete`, 'learner'],
    ['certificate list', '/certificates', 'learner'],
    ['one certificate', `/certificates/${CERT.id}`, 'learner'],
    ["organization's certificates", '/o/abc/manage/certificates', 'org_admin'],
    ["instructor's learner list", '/o/abc/teach/learners', 'org_admin+instructor'],
  ]) {
    test(`the ${name} shows the certificate's completion date`, async ({ page }) => {
      await open(page, path, role)
      await expect(page.locator('main').getByText(DAY).first()).toBeVisible()
      await expect(page.getByText('25 Dec 2026')).toHaveCount(0)
    })
  }
})

test.describe('west of UTC', () => {
  test.use({ timezoneId: 'America/New_York' })
  test('the public checker shows the date it was given, not the day before', async ({ page }) => {
    await mockSupabase(page, {
      functions: { 'certificate-verify': () => ({ json: { valid: true, participantName: 'ZZ Lea One', courseTitle: COURSE.title, organizationName: ORG.name, completedOn: '2026-12-24' } }) },
    })
    await page.goto('/verify-certificate')
    await page.getByRole('textbox', { name: 'Certificate ID' }).fill(CERT.code)
    await page.getByRole('button', { name: 'Check certificate' }).click()
    await expect(page.getByText(DAY)).toBeVisible()
  })
})
