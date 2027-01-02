import { expect, test, type Page } from '@playwright/test'
import { mockSupabase, sessionTables, signIn, USER, type Handler, type Mock } from './mock-supabase.js'

/*
 * Test round 2: short forms outside the course workspace ask before typed text is lost (issues 32, 36 and 48), and
 * never ask when nothing would be lost.
 */
const ORG_ID = '00000000-0000-4000-8000-0000000000b1'

async function asPlatformAdmin(page: Page, extra: { rpc?: Record<string, Handler>; tables?: Record<string, Handler> } = {}): Promise<Mock> {
  await signIn(page)
  return mockSupabase(page, {
    tables: { ...sessionTables(), platform_admins: () => ({ json: [{ user_id: USER.id }] }), courses: () => ({ json: [] }), ...extra.tables },
    rpc: { platform_report: () => ({ json: [] }), organization_requests: () => ({ json: [] }), ...extra.rpc },
  })
}

test.describe('New organization (issue 32)', () => {
  const question = (page: Page) => page.getByRole('dialog', { name: 'Leave without saving?' })
  const name = (page: Page) => page.getByLabel('Organization name')
  const open = async (page: Page) => {
    await page.goto('/admin/organizations')
    await page.getByRole('link', { name: 'New organization' }).first().click()
    await expect(name(page)).toBeVisible()
  }

  const ways: Array<[string, (page: Page) => Promise<unknown>]> = [
    ['Cancel', (page) => page.getByRole('main').getByRole('link', { name: 'Cancel' }).click()],
    ['a menu link', (page) => page.getByRole('navigation').getByRole('link', { name: 'Courses', exact: true }).first().click()],
    ['Back', (page) => page.goBack()],
  ]
  for (const [way, leave] of ways) {
    test(`${way} asks before the typed name is lost`, async ({ page }) => {
      await asPlatformAdmin(page)
      await open(page)
      await name(page).fill('ZZ Test Training Co')
      await leave(page)
      await expect(question(page)).toContainText("You have changes that aren't saved. If you leave now, they're lost.")
      await question(page).getByRole('button', { name: 'Keep editing' }).click()
      await expect(page).toHaveURL('/admin/organizations/new')
      await expect(name(page)).toHaveValue('ZZ Test Training Co')
      await leave(page)
      await question(page).getByRole('button', { name: 'Leave without saving' }).click()
      await expect(page).not.toHaveURL('/admin/organizations/new')
    })
  }

  test('an empty form and a created organization ask nothing', async ({ page }) => {
    await asPlatformAdmin(page, { rpc: { create_organization: () => ({ json: ORG_ID }) } })
    await open(page)
    await page.getByRole('main').getByRole('link', { name: 'Cancel' }).click()
    await expect(page).toHaveURL('/admin/organizations')
    await open(page)
    await name(page).fill('ZZ Test Training Co')
    await page.getByRole('button', { name: 'Create organization' }).click()
    await expect(page).toHaveURL(`/admin/organizations/${ORG_ID}`)
    await expect(question(page)).toHaveCount(0)
  })
})

test.describe('Request a workspace (issue 36)', () => {
  const question = (page: Page) => page.getByRole('dialog', { name: 'Leave without sending?' })
  const name = (page: Page) => page.getByLabel('Organization name')
  const open = async (page: Page) => {
    const mock = await mockSupabase(page, { functions: { 'organisation-request': () => ({ json: { reference: 'REQ-F001AB' } }) } })
    await page.goto('/')
    await page.getByRole('contentinfo').getByRole('link', { name: 'Request a workspace' }).click()
    await expect(name(page)).toBeVisible()
    return mock
  }
  const fillValid = async (page: Page) => {
    await name(page).fill('ZZ Test Training Co')
    await page.getByLabel('Type of organization').selectOption('company')
    await page.getByLabel('About your organization').fill('ZZ A fictional training company.')
    await page.getByLabel('Address', { exact: true }).fill('ZZ 1 Test Street, Nairobi')
    await page.getByLabel('Country').fill('Kenya')
    await page.getByLabel('Full name').fill('Test Contact')
    await page.getByLabel('Work email').fill('contact@zz-test.example')
    await page.getByLabel('Your role').fill('Head of training')
    await page.getByLabel("Representative's name").fill('Test Contact')
    await page.getByLabel("Representative's job title").fill('Director')
    await page.getByLabel('Number of learners').selectOption('26-100')
    await page.getByRole('radio', { name: 'No', exact: true }).check()
    await page.getByLabel('Administrator 1 name').fill('Admin One')
    await page.getByLabel('Administrator 1 email').fill('admin.one@zz-test.example')
    await page.getByRole('checkbox', { name: /I accept the Terms of Use/ }).check()
  }

  test('a link in the header and Back ask before the answers are lost', async ({ page }) => {
    await open(page)
    await name(page).fill('ZZ Test Training Co')
    for (const leave of [() => page.getByRole('banner').getByRole('link', { name: 'Courses' }).click(), () => page.goBack()]) {
      await leave()
      await expect(question(page)).toContainText("Your answers aren't sent yet. If you leave now, they're lost.")
      await question(page).getByRole('button', { name: 'Stay' }).click()
      await expect(page).toHaveURL('/request-workspace')
      await expect(name(page)).toHaveValue('ZZ Test Training Co')
    }
    await page.goBack()
    await question(page).getByRole('button', { name: 'Leave without sending' }).click()
    await expect(page).toHaveURL('/')
  })

  test('the terms open in a new tab, so the form keeps its text', async ({ page }) => {
    await open(page)
    await name(page).fill('ZZ Test Training Co')
    for (const [link, path] of [['Terms of Use', '/terms'], ['Privacy Policy', '/privacy']]) {
      const opened = page.waitForEvent('popup')
      await page.getByRole('main').getByRole('link', { name: `${link} (opens in a new tab)` }).click()
      const tab = await opened
      await expect(tab).toHaveURL(path)
      await tab.close()
      await expect(question(page)).toHaveCount(0)
      await expect(name(page)).toHaveValue('ZZ Test Training Co')
    }
  })

  test('the check step asks too, and a sent request asks nothing', async ({ page }) => {
    await open(page)
    await fillValid(page)
    await page.getByRole('button', { name: 'Review request' }).click()
    await expect(page.getByRole('heading', { name: 'Check your request' })).toBeFocused()
    await page.goBack()
    await question(page).getByRole('button', { name: 'Stay' }).click()
    await page.getByRole('button', { name: 'Send request' }).click()
    await expect(page.getByRole('heading', { name: 'Request received' })).toBeVisible()
    await page.getByRole('link', { name: 'Browse courses' }).click()
    await expect(page).toHaveURL('/catalog')
    await expect(question(page)).toHaveCount(0)
  })

  test('an untouched form asks nothing', async ({ page }) => {
    await open(page)
    await page.goBack()
    await expect(page).toHaveURL('/')
  })
})

const ORG = { id: ORG_ID, name: 'ABC Corporation', slug: 'abc', status: 'active' }

test.describe('Create course and Invite people (issue 48)', () => {
  const course = (id: string, title: string) => ({ id, org_id: ORG_ID, owner_type: 'organization', title, slug: id, summary: '', thumbnail_path: null, status: 'published', visibility: 'organization', enrollment_policy: 'assigned', publication_requested_at: null, updated_at: '2026-12-26T00:00:00Z', published_at: '2026-12-26T00:00:00Z', course_staff: [{ user_id: USER.id }], course_modules: [] })

  async function asOrgAdmin(page: Page) {
    await signIn(page)
    return mockSupabase(page, {
      tables: {
        ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'org_admin' }, { role: 'instructor' }], organizations: ORG }]),
        courses: () => ({ json: [course('c1', 'Fire safety'), course('c2', 'Tidy desks')] }),
        enrollments: () => ({ json: [] }),
        invitations: () => ({ json: [] }),
      },
      rpc: {
        create_course: () => ({ json: 'c3' }),
        course_learning_summary: () => ({ json: [] }),
        organization_members: () => ({ json: [] }),
        organization_suspended_members: () => ({ json: [] }),
        organization_domains: () => ({ json: [] }),
        claim_domain_membership: () => ({ json: { status: 'not_eligible' } }),
      },
      functions: { invitations: () => ({ json: { invitationId: 'inv1', emailSent: true } }) },
    })
  }

  /** By the menu, so that Back stays inside the app. */
  const menu = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name, exact: true }).first().click()

  for (const [where, from, path, other, sign] of [
    ['an organization', '/o/abc/manage', '/o/abc/teach/courses', 'Learners', asOrgAdmin],
    ['the platform', '/admin/reports', '/admin/courses', 'Organizations', asPlatformAdmin],
  ] as const) {
    test(`a new course of ${where}: the menu, Back and Cancel ask before the title is lost`, async ({ page }) => {
      await sign(page)
      await page.goto(from)
      await menu(page, 'Courses')
      await page.getByRole('button', { name: 'Create course' }).click()
      const title = page.getByLabel('Course title')
      await title.fill('ZZ New course')
      const question = page.getByRole('dialog', { name: 'Leave without saving?' })
      for (const leave of [
        () => menu(page, other),
        () => page.goBack(),
        () => page.getByRole('form', { name: 'Create a course' }).getByRole('button', { name: 'Cancel' }).click(),
      ]) {
        await leave()
        await question.getByRole('button', { name: 'Keep editing' }).click()
        await expect(question).toBeHidden()
        await expect(title).toHaveValue('ZZ New course')
      }
      await page.getByRole('form', { name: 'Create a course' }).getByRole('button', { name: 'Cancel' }).click()
      await question.getByRole('button', { name: 'Leave without saving' }).click()
      await expect(title).toHaveCount(0)
      await expect(page).toHaveURL(path)
    })
  }

  test('searching or filtering the list, an empty form and a created course ask nothing', async ({ page }) => {
    await asOrgAdmin(page)
    await page.goto('/o/abc/teach/courses')
    await page.getByRole('button', { name: 'Create course' }).click()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByLabel('Course title')).toHaveCount(0)
    await page.getByRole('button', { name: 'Create course' }).click()
    await page.getByLabel('Course title').fill('ZZ New course')
    await page.getByLabel('Search by title').fill('fire')
    await expect(page).toHaveURL('/o/abc/teach/courses?q=fire')
    await page.getByRole('tab', { name: /^Published/ }).click()
    await expect(page).toHaveURL(/status=published/)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByLabel('Course title')).toHaveValue('ZZ New course')
    await page.getByRole('button', { name: 'Create draft course' }).click()
    await expect(page).toHaveURL('/o/abc/teach/courses/c3')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  const TYPED = 'one@example.test\ntwo@example.test'
  const SENDING = { name: 'Leave without sending?' }
  const TEXT = "The addresses you typed aren't sent yet. If you leave now, they're lost."
  const openInvite = async (page: Page) => {
    await asOrgAdmin(page)
    await page.goto('/o/abc/manage')
    await menu(page, 'People')
    await page.getByRole('button', { name: 'Invite people' }).click()
    await expect(page.getByLabel('Email addresses')).toBeFocused()
  }

  test('Invite people: Escape, Cancel and Back ask before the addresses are lost', async ({ page }) => {
    await openInvite(page)
    const box = page.getByLabel('Email addresses')
    const question = page.getByRole('dialog', SENDING)
    await box.fill(TYPED)
    for (const leave of [() => page.keyboard.press('Escape'), () => page.getByRole('button', { name: 'Cancel' }).click(), () => page.goBack()]) {
      await leave()
      await expect(question).toContainText(TEXT)
      await expect(question.getByRole('button', { name: 'Keep editing' })).toBeFocused()
      await expect(question.getByRole('button', { name: 'Leave without sending' })).toBeVisible()
      await question.getByRole('button', { name: 'Keep editing' }).click()
      await expect(question).toBeHidden()
      await expect(box).toHaveValue(TYPED)
    }
    await page.getByRole('button', { name: 'Cancel' }).click()
    await question.getByRole('button', { name: 'Leave without sending' }).click()
    await expect(box).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Invite people' })).toBeFocused()
  })

  test('Escape in the question closes only the question, and the text and the focus stay', async ({ page }) => {
    await openInvite(page)
    const box = page.getByLabel('Email addresses')
    const question = page.getByRole('dialog', SENDING)
    await box.pressSequentially('one@example.test')
    for (let round = 0; round < 3; round++) {
      await page.keyboard.press('Escape')
      await expect(question).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(question).toBeHidden()
      await expect(box).toBeVisible()
      await expect(box).toBeFocused()
      await expect(box).toHaveValue('one@example.test')
    }
  })

  test('an empty dialog and sent invitations ask nothing', async ({ page }) => {
    await openInvite(page)
    await page.keyboard.press('Escape')
    await expect(page.getByLabel('Email addresses')).toHaveCount(0)
    await page.getByRole('button', { name: 'Invite people' }).click()
    await page.getByLabel('Email addresses').fill(TYPED)
    await page.getByRole('button', { name: 'Send 2 invitations' }).click()
    await expect(page).toHaveURL('/o/abc/manage/members?tab=invitations')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('Invite Organization Admins asks too', async ({ page }) => {
    await asPlatformAdmin(page, {
      tables: {
        organizations: () => ({ json: [{ ...ORG, created_at: '2026-11-10T10:00:00Z', activated_at: '2026-11-11T10:00:00Z', suspended_at: null }] }),
        organization_memberships: () => ({ json: [] }),
        invitations: () => ({ json: [] }),
      },
      rpc: { platform_report: () => ({ json: [{ org_id: ORG_ID, org_name: ORG.name, org_status: 'active', created_at: '2026-11-10T10:00:00Z' }] }) },
    })
    await page.goto('/admin/organizations')
    await page.getByRole('link', { name: ORG.name }).click()
    await page.getByRole('button', { name: 'Invite an admin' }).click()
    await page.getByLabel('Email addresses').fill('one@example.test')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', SENDING)).toContainText(TEXT)
    await page.keyboard.press('Escape')
    await page.goBack()
    await expect(page.getByRole('dialog', { name: 'Leave without saving?' })).toContainText("You have changes that aren't saved. If you leave now, they're lost.")
    await page.getByRole('button', { name: 'Keep editing' }).click()
    await expect(page.getByLabel('Email addresses')).toHaveValue('one@example.test')
  })
})
