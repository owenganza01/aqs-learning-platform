import { expect, test, type Page } from '@playwright/test'
import { COURSE_URL, finished, openWorkspace } from './authoring-db.js'
import { COURSE, mockSupabase, sessionTables, signIn } from './mock-supabase.js'

/*
 * Found on staging, 30 December 2026: a course due on 1 January, assigned on a computer in Rwanda's time zone, said
 * "2 Jan 2027" one hour further east. A due date is a day, not a moment: whoever assigns it and whoever reads it,
 * wherever they are, see the same one. Mocked API; synthetic data only.
 */
const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ZZ Training Co', slug: 'abc', status: 'active' }
const DAY = '1 Jan 2027'

async function open(page: Page, path: string, due_at: string, role = 'learner') {
  await page.clock.setFixedTime(new Date('2026-12-30T09:00:00Z'))
  await signIn(page)
  const enrollment = { id: 'e1', course_id: COURSE.id, status: 'active', source: 'assigned', enrolled_at: '2026-12-01T00:00:00Z', due_at, completed_at: null }
  await mockSupabase(page, {
    tables: {
      ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: role.split('+').map((r) => ({ role: r })), organizations: ORG }]),
      courses: () => ({ json: [{ ...COURSE, org_id: ORG.id, owner_type: 'organization', status: 'published', ...(role === 'learner' ? {} : { course_modules: [], course_staff: [] }) }] }),
      course_instructor_names: () => ({ json: [] }),
      enrollments: () => ({ json: [enrollment] }),
      lesson_progress: () => ({ json: [] }),
      quizzes: () => ({ json: [] }),
      quiz_attempts: () => ({ json: [] }),
      lesson_contents: () => ({ json: [] }),
      lesson_resources: () => ({ json: [] }),
    },
    rpc: {
      my_certificates: () => ({ json: [] }),
      my_enrolled_course_titles: () => ({ json: [] }),
      claim_domain_membership: () => ({ json: { status: 'not_eligible' } }),
      course_people: () => ({ json: [] }),
      course_learners: () => ({ json: [{ user_id: 'u1', display_name: 'ZZ Lea One', ...enrollment, lessons_completed: 0, lessons_total: 2 }] }),
    },
  })
  await page.goto(path)
}

for (const zone of ['Africa/Nairobi', 'Africa/Kigali', 'Pacific/Auckland', 'America/New_York']) {
  test.describe(`read in ${zone}`, () => {
    test.use({ timezoneId: zone })
    for (const [name, path, role] of [
      ['learner home', '/learn', 'learner'],
      ['my courses', '/my-courses', 'learner'],
      ['course page', `/courses/${COURSE.id}`, 'learner'],
      ["instructor's learner list", '/o/abc/teach/learners', 'org_admin+instructor'],
    ]) {
      // The first is how the form saved it in Rwanda until today, the second how it saves it now.
      for (const due of zone.startsWith('Africa') ? ['2027-01-01T21:59:00Z', '2027-01-01T23:59:00Z'] : ['2027-01-01T23:59:00Z']) {
        test(`${name}: due ${due}`, async ({ page }) => {
          await open(page, path, due, role)
          await expect(page.locator('main').getByText(DAY).first()).toBeVisible()
          await expect(page.getByText(/(31 Dec 2026|2 Jan 2027)/)).toHaveCount(0)
          await expect(page.locator('main').getByText(/^(Overdue ·|Was due)/)).toHaveCount(0)
        })
      }
    }
  })

  test.describe(`assigned in ${zone}`, () => {
    test.use({ timezoneId: zone })
    test('the day chosen is the day saved', async ({ page }) => {
      const db = finished()
      db.course.status = 'published'
      db.roles = ['org_admin']
      const mock = await openWorkspace(page, db, `${COURSE_URL}?tab=access`)
      const form = page.getByRole('region', { name: 'Learners', exact: true })
      await form.getByLabel('Member').selectOption({ index: 1 })
      await form.getByLabel('Due date').fill('2027-01-01')
      await form.getByRole('button', { name: 'Assign course' }).click()
      await expect(form.getByText(/^Assigned to /)).toBeVisible()
      const sent = mock.calls.find((c) => c.name === 'assign_course')?.body as { p_due_at: string }
      expect(sent.p_due_at).toBe('2027-01-01T23:59:00.000Z')
    })
  })
}
