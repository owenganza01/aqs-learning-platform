import { expect, test, type Page } from '@playwright/test'
import { settleAnimations } from '../e2e/settle-animations.js'
import { chooseAction, invite as sendInvitation } from './admin-steps.js'
import { mockSupabase, sessionTables, signIn, USER, type Handler } from './mock-supabase.js'

// WP-6: the Organisation and Platform Admin workflows, against a MOCKED Supabase API. Synthetic data only.
// Nothing typed is lost without asking, a failed refresh keeps the page, messages belong to the last action,
// and lists say plainly what they show.

const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ZZ Training Co', slug: 'abc', status: 'active' }
const REQ_ID = '00000000-0000-4000-8000-00000000f001'
const PAST = '2026-10-08T00:00:00Z'
const FUTURE = '2099-01-01T00:00:00Z'
const FAIL = { status: 500, json: { code: 'XX000', message: 'down' } }

const invite = (id: string, email: string, expires_at: string) => ({
  id, org_id: ORG.id, email, role: 'org_admin', status: 'pending', created_at: '2026-10-01T00:00:00Z', expires_at, accepted_at: null, revoked_at: null,
})
const REPORT = {
  org_id: ORG.id, org_name: ORG.name, org_status: 'active', created_at: '2026-10-01T00:00:00Z', activated_at: '2026-10-02T00:00:00Z',
  active_org_admins: 1, active_instructors: 2, active_learners: 4, pending_org_admin_invites: 0, pending_instructor_invites: 0, pending_learner_invites: 0,
  courses_draft: 0, courses_published: 1, courses_archived: 0, platform_admins: null,
}
const REQUEST = {
  id: REQ_ID, reference: 'REQ-F001AB', organization_name: 'ZZ Test Training Co', organization_type: 'company', country: 'Kenya', learner_range: '26-100',
  status: 'in_review', submitted_at: '2026-11-10T08:00:00Z', org_id: null, website: 'https://zz-test.example', contact_name: 'Test Contact',
  contact_email: 'contact@zz-test.example', contact_role: 'Head of training', contact_phone: null, training_needs: 'Safety induction.',
  wants_domain_admission: false, email_domain: null, proposed_admin_emails: [], review_started_by_name: 'Ada Learner',
  review_started_at: '2026-11-10T09:00:00Z', decided_by_name: null, decided_at: null, decision_note: null,
}

async function platform(page: Page, o: { rpc?: Record<string, Handler>; tables?: Record<string, Handler>; functions?: Record<string, Handler> } = {}) {
  await signIn(page)
  return mockSupabase(page, {
    tables: {
      ...sessionTables(),
      platform_admins: () => ({ json: [{ user_id: USER.id }] }),
      organizations: () => ({ json: [{ ...ORG, created_at: '2026-10-01T00:00:00Z', activated_at: '2026-10-02T00:00:00Z', suspended_at: null }] }),
      organization_memberships: () => ({ json: [{ user_id: USER.id, created_at: '2026-10-02T00:00:00Z', membership_roles: [{ role: 'org_admin' }] }] }),
      invitations: () => ({ json: [invite('i1', 'admin.one@zz-test.example', FUTURE)] }),
      ...o.tables,
    },
    rpc: {
      platform_report: ({ body }) => {
        const wanted = (body as { p_status?: string | null } | null)?.p_status
        return { json: !wanted || wanted === REPORT.org_status ? [REPORT] : [] }
      },
      organization_profile: () => ({
        json: [{ organization_type: 'company', country: 'Kenya', website: null, contact_name: 'Test Contact', contact_email: 'contact@zz-test.example', updated_at: '2026-11-10T09:00:00Z' }],
      }),
      organization_origin_request: () => ({ json: [] }),
      organization_request_detail: () => ({ json: [REQUEST] }),
      organization_requests: () => ({ json: [REQUEST] }),
      organization_request_history: () => ({ json: [] }),
      organization_request_documents: () => ({
        json: [{ id: 'd1', file_name: 'registration.pdf', content_type: 'application/pdf', size_bytes: 2048, uploaded: true, created_at: '2026-11-10T08:00:00Z' }],
      }),
      revoke_invitation: () => ({ json: null }),
      ...o.rpc,
    },
    functions: o.functions ?? {},
  })
}

const confirmIn = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name }).click()

test('an empty status filter does not say there are no organizations at all', async ({ page }) => {
  await platform(page)
  await page.goto('/admin/organizations')
  await expect(page.getByRole('cell', { name: ORG.name, exact: true })).toBeVisible()
  await page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: /Suspended/ }).click()
  await expect(page.getByText('No organization has this status.')).toBeVisible()
  await expect(page.getByText('Create the first organization for a client.')).toHaveCount(0)
})

/* Issue 30: the suggestion was cut in the middle of a word break and ended with a hyphen, which the form refuses. */
test('new organization: a long name suggests an address that is accepted', async ({ page }) => {
  const mock = await platform(page, { rpc: { create_organization: () => ({ json: ORG.id }) } })
  await page.goto('/admin/organizations/new')
  await page.getByLabel('Organization name').fill(`${'a'.repeat(62)} Training`)
  await page.getByRole('button', { name: 'Create organization' }).click()
  await expect(page).toHaveURL(`/admin/organizations/${ORG.id}`)
  expect(mock.calls.find((c) => c.name === 'create_organization')?.body).toMatchObject({ p_slug: 'a'.repeat(62) })
})

/* Issue 28: a taken address said "Something went wrong", and a name of spaces or a short address was refused only after sending. */
test('new organization: a taken web address says so above the button', async ({ page }) => {
  const taken = { status: 409, json: { code: '23505', message: 'duplicate key value violates unique constraint "organizations_slug_key"' } }
  await platform(page, { rpc: { create_organization: () => taken } })
  await page.goto('/admin/organizations/new')
  await page.getByLabel('Organization name').fill('ZZ Training Co')
  await page.getByRole('button', { name: 'Create organization' }).click()
  await expect(page.getByRole('alert')).toHaveText('That web address is already in use. Choose another.')
  await expect(page.getByLabel('Web address')).toHaveValue('zz-training-co')
})

test('new organization: a name of spaces and a short address are refused before anything is sent', async ({ page }) => {
  const mock = await platform(page, { rpc: { create_organization: () => ({ json: ORG.id }) } })
  await page.goto('/admin/organizations/new')
  const name = page.getByLabel('Organization name')
  const address = page.getByLabel('Web address')
  const create = page.getByRole('button', { name: 'Create organization' })
  await expect(address).toHaveAccessibleDescription('Used in links such as /o/your-name. 3 to 63 lowercase letters, numbers and hyphens.')
  await name.fill('   ')
  await address.fill('zz-training')
  await create.click()
  await expect(name).toHaveAccessibleDescription("Enter the organization's name.")
  await expect(name).toBeFocused()
  await name.fill('ZZ Training Co')
  await expect(name).toHaveAccessibleDescription('')
  await address.fill('zz')
  await create.click()
  await expect(address).toBeFocused()
  expect(await address.evaluate((field: HTMLInputElement) => field.validity.tooShort)).toBe(true)
  expect(mock.calls.some((c) => c.name === 'create_organization')).toBe(false)
})

test('support lookup uses plain words, shows an expired invitation as expired, and clears old results', async ({ page }) => {
  let down = false
  await platform(page, { rpc: { platform_find_invitations: () => (down ? FAIL : { json: [invite('i1', 'late@zz-test.example', PAST)] }) } })
  await page.goto('/admin/users')
  await page.getByLabel('Case reference').fill('CASE-1')
  await page.getByLabel('Reason').fill('Support ticket')
  await page.getByLabel('Email address').fill('late@zz-test.example')
  await page.getByRole('button', { name: 'Look up' }).click()
  const table = page.getByRole('table')
  await expect(table).toContainText('Organization Admin')
  await expect(table).toContainText('Expired')
  await expect(table).not.toContainText('org_admin')
  down = true
  await page.getByRole('button', { name: 'Look up' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByText('late@zz-test.example', { exact: true })).toHaveCount(0)
})

/* Issue 33: the results came below a tall form, and nothing near the button said that the lookup had finished. */
test('support lookup: what was found is said beside the button, in view on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  let found = [invite('i1', 'one@zz-test.example', FUTURE)]
  await platform(page, { rpc: { platform_find_invitations: () => ({ json: found }) } })
  await page.goto('/admin/users')
  const panel = page.getByRole('region', { name: 'Support lookup', exact: true })
  const button = panel.getByRole('button', { name: 'Look up' })
  const count = panel.getByRole('status').filter({ hasText: /invitation/i })
  await page.getByLabel('Case reference').fill('CASE-1')
  await page.getByLabel('Reason').fill('Support ticket')
  await page.getByLabel('Email address').fill('one@zz-test.example')
  await button.click()
  await expect(count).toHaveText('1 invitation found. See it below.')
  await expect(count).toBeInViewport({ ratio: 1 })
  await settleAnimations(page)
  const [line, beside] = [(await count.boundingBox())!, (await button.boundingBox())!]
  expect(line.x).toBeGreaterThanOrEqual(beside.x + beside.width)
  // "Was revoked" takes its place; the two never stand together.
  await page.getByRole('button', { name: 'Revoke one@zz-test.example' }).click()
  await confirmIn(page, 'Revoke invitation')
  await expect(panel.getByText('The invitation for one@zz-test.example was revoked.')).toBeVisible()
  await expect(panel.getByText('1 invitation found. See it below.')).toHaveCount(0)

  found = ['i1', 'i2', 'i3'].map((id) => invite(id, 'one@zz-test.example', FUTURE))
  await button.click()
  await expect(count).toHaveText('3 invitations found. See them below.')
  found = []
  await button.click()
  await expect(count).toHaveText('No invitations match.')
})

/* Issue 34: the results didn't say which organization had invited the person, and it couldn't be searched for. */
const SECOND = { ...REPORT, org_id: '00000000-0000-4000-8000-0000000000b2', org_name: 'ZZ Second Org' }
const LONG = 'firstname.middlename.lastname-of-the-safety-team@training.zz-test.example'

for (const width of [1440, 1024, 390]) {
  test(`support lookup: each result names its organization, and Revoke stays in reach at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await platform(page, {
      rpc: {
        platform_report: () => ({ json: [REPORT, SECOND] }),
        platform_find_invitations: () => ({ json: [invite('i1', LONG, FUTURE), { ...invite('i2', 'two@zz-test.example', FUTURE), org_id: SECOND.org_id }, { ...invite('i3', 'three@zz-test.example', PAST), org_id: 'gone' }] }),
      },
    })
    await page.goto('/admin/users')
    await page.getByLabel('Case reference').fill('CASE-1')
    await page.getByLabel('Reason').fill('Support ticket')
    await page.getByLabel('Email address').fill(LONG)
    await page.getByRole('button', { name: 'Look up' }).click()
    const table = page.getByRole('table')
    const row = (email: string) => table.getByRole('row').filter({ hasText: email })
    await expect(row(LONG).getByRole('link', { name: ORG.name })).toHaveAttribute('href', `/admin/organizations/${ORG.id}`)
    await expect(row('two@zz-test.example').getByRole('link', { name: 'ZZ Second Org' })).toHaveAttribute('href', `/admin/organizations/${SECOND.org_id}`)
    await expect(row('three@zz-test.example')).toContainText('Organization name not available')
    await expect(row('three@zz-test.example').getByRole('link')).toHaveCount(0)
    await expect(table.getByRole('columnheader')).toHaveCount(6)
    // The whole table fits, so nothing has to be scrolled sideways for the button.
    const revoke = (await table.getByRole('button', { name: `Revoke ${LONG}` }).boundingBox())!
    const around = (await page.getByRole('region', { name: 'Lookup results' }).boundingBox())!
    expect(revoke.x + revoke.width).toBeLessThanOrEqual(around.x + around.width)
  })
}

test('support lookup: an organization is enough to search by, with a case reference and a reason', async ({ page }) => {
  const mock = await platform(page, { rpc: { platform_report: () => ({ json: [REPORT, SECOND, { ...REPORT, org_id: null, org_name: null }] }), platform_find_invitations: () => ({ json: [] }) } })
  await page.goto('/admin/users')
  const organization = page.getByLabel('Organization')
  await expect(organization.locator('option')).toHaveText(['Any organization', ORG.name, 'ZZ Second Org'])
  await organization.selectOption({ label: 'ZZ Second Org' })
  const search = page.getByRole('button', { name: 'Look up' })
  await expect(search).toBeDisabled()
  await page.getByLabel('Case reference').fill('CASE-1')
  await expect(search).toBeDisabled()
  await page.getByLabel('Reason').fill('Support ticket')
  await search.click()
  await expect(page.getByText('Check what you entered. An email address must be complete.')).toBeVisible()
  expect(mock.calls.find((c) => c.name === 'platform_find_invitations')?.body).toEqual({ p_case_ref: 'CASE-1', p_reason: 'Support ticket', p_org: SECOND.org_id, p_email: null, p_invitation: null })
})

test('support lookup: without the list of organizations the lookup still works', async ({ page }) => {
  await platform(page, { rpc: { platform_report: () => FAIL, platform_find_invitations: () => ({ json: [invite('i1', 'one@zz-test.example', FUTURE)] }) } })
  await page.goto('/admin/users')
  await expect(page.getByLabel('Organization').locator('option')).toHaveText(['Any organization'])
  await page.getByLabel('Case reference').fill('CASE-1')
  await page.getByLabel('Reason').fill('Support ticket')
  await page.getByLabel('Email address').fill('one@zz-test.example')
  await page.getByRole('button', { name: 'Look up' }).click()
  await expect(page.getByRole('table').getByRole('row').filter({ hasText: 'one@zz-test.example' })).toContainText('Organization name not available')
  await expect(page.getByRole('button', { name: 'Revoke one@zz-test.example' })).toBeVisible()
})

test('organization page: a failed refresh keeps the page, and says so', async ({ page }) => {
  let down = false
  await platform(page, { tables: { invitations: () => (down ? FAIL : { json: [invite('i1', 'admin.one@zz-test.example', FUTURE)] }) } })
  await page.goto(`/admin/organizations/${ORG.id}?tab=people`)
  await page.getByLabel('Search by email').fill('admin')
  down = true
  await page.getByRole('button', { name: 'Revoke the invitation for admin.one@zz-test.example' }).click()
  await confirmIn(page, 'Revoke invitation')
  await expect(page.getByText('The invitation for admin.one@zz-test.example was revoked.')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: "We couldn't refresh this page" })).toBeVisible()
  await expect(page.getByLabel('Search by email')).toHaveValue('admin')
})

test('organization page: a new invitation replaces the previous message; its one-time link survives saving the profile', async ({ page }) => {
  await platform(page, {
    rpc: { set_organization_profile: () => ({ json: null }) },
    functions: { invitations: () => ({ json: { invitationId: 'i2', emailSent: false, link: 'http://localhost/invite#t=abc' } }) },
  })
  await page.goto(`/admin/organizations/${ORG.id}?tab=people`)
  await page.getByRole('button', { name: 'Revoke the invitation for admin.one@zz-test.example' }).click()
  await confirmIn(page, 'Revoke invitation')
  await expect(page.getByText('The invitation for admin.one@zz-test.example was revoked.')).toBeVisible()
  await sendInvitation(page, 'admin.two@zz-test.example', 'Invite an admin')
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible()
  await page.getByRole('tab', { name: 'Details' }).click()
  await page.getByLabel('Country').fill('Uganda')
  await page.getByRole('button', { name: 'Save profile' }).click()
  await expect(page.getByText('The organization profile was saved.')).toBeVisible()
  await page.getByRole('tab', { name: /^People/ }).click()
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible()
})

test('organization page: details that are not saved are asked about before another tab opens', async ({ page }) => {
  await platform(page)
  await page.goto(`/admin/organizations/${ORG.id}?tab=details`)
  await page.getByLabel('Country').fill('Uganda')
  await page.getByRole('tab', { name: 'Overview' }).click()
  await confirmIn(page, 'Keep editing')
  await expect(page.getByLabel('Country')).toHaveValue('Uganda')
  await page.getByRole('tab', { name: 'Overview' }).click()
  await confirmIn(page, 'Leave without saving')
  await expect(page.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true')
})

/* Issue 91: the database refused these, and the page then pointed at "Type of organization". */
test('organization page: a website or email in the wrong form is refused at its field, before it is sent', async ({ page }) => {
  const mock = await platform(page, { rpc: { set_organization_profile: () => ({ json: null }) } })
  await page.goto(`/admin/organizations/${ORG.id}?tab=details`)
  const website = page.getByLabel('Website')
  const email = page.getByLabel('Primary contact email')
  const save = page.getByRole('button', { name: 'Save profile' })
  await expect(website).toHaveAccessibleDescription('Starting with http:// or https://.')
  await website.fill('www.zz-test.example')
  await expect(website).toHaveAccessibleDescription(/Enter a web address starting with http:\/\/ or https:\/\/\./)
  await save.click()
  await expect(website).toBeFocused()
  await website.fill(' https://zz-test.example ')
  await expect(website).toHaveAccessibleDescription('Starting with http:// or https://.')

  await email.fill('zz-contact@zz')
  await expect(email).toHaveAccessibleDescription('Enter a valid email address, like name@example.com.')
  await save.click()
  await expect(email).toBeFocused()
  await email.fill('')
  await expect(email).toHaveAccessibleDescription('Enter the contact’s email address.')
  expect(mock.calls.some((c) => c.name === 'set_organization_profile')).toBe(false)

  await email.fill('zz-contact@zz-test.example')
  await save.click()
  await expect(page.getByText('The organization profile was saved.')).toBeVisible()
  expect(mock.calls.find((c) => c.name === 'set_organization_profile')?.body).toMatchObject({ p_website: 'https://zz-test.example', p_contact_email: 'zz-contact@zz-test.example' })
})

/* A refusal that names no field doesn't move the focus to one. */
test('organization page: a failed save of the profile leaves the focus where it was', async ({ page }) => {
  await platform(page, { rpc: { set_organization_profile: () => FAIL } })
  await page.goto(`/admin/organizations/${ORG.id}?tab=details`)
  await page.getByLabel('Country').fill('Uganda')
  await page.getByLabel('Country').press('ControlOrMeta+s')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByLabel('Country')).toBeFocused()
})

test("organization page: a Platform Admin corrects the organization's name", async ({ page }) => {
  let name = ORG.name
  const mock = await platform(page, {
    tables: { organizations: () => ({ json: [{ ...ORG, name, created_at: '2026-10-01T00:00:00Z', activated_at: '2026-10-02T00:00:00Z', suspended_at: null }] }) },
    rpc: { rename_organization: ({ body }) => { name = (body as { p_name: string }).p_name; return { json: null } } },
  })
  await page.goto(`/admin/organizations/${ORG.id}?tab=details`)
  const field = page.getByLabel('Organization name')
  await expect(page.getByText('certificates already issued keep the name printed on them.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save name' })).toHaveCount(0)
  await field.fill('  Harbour   Training Ltd ')
  await page.getByRole('button', { name: 'Save name' }).click()
  await expect(page.getByText('The name is now Harbour Training Ltd.')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: /Harbour Training Ltd/ })).toBeVisible()
  expect(mock.calls.filter((c) => c.name === 'rename_organization').map((c) => c.body)).toEqual([{ p_org: ORG.id, p_name: 'Harbour Training Ltd' }])
})

test('organization page: an admin who belongs to it sees the new name in the workspace menu without reloading', async ({ page }) => {
  let name = ORG.name
  const org = () => ({ ...ORG, name, created_at: '2026-10-01T00:00:00Z', activated_at: '2026-10-02T00:00:00Z', suspended_at: null })
  await platform(page, {
    tables: {
      organizations: () => ({ json: [org()] }),
      organization_memberships: () => ({
        json: [{ id: 'm1', user_id: USER.id, org_id: ORG.id, status: 'active', created_at: '2026-10-02T00:00:00Z', membership_roles: [{ role: 'org_admin' }], organizations: org() }],
      }),
    },
    rpc: { rename_organization: ({ body }) => { name = (body as { p_name: string }).p_name; return { json: null } } },
  })
  await page.goto(`/admin/organizations/${ORG.id}?tab=details`)
  await page.getByLabel('Organization name').fill('Harbour Training Ltd')
  await page.getByRole('button', { name: 'Save name' }).click()
  await expect(page.getByText('The name is now Harbour Training Ltd.')).toBeVisible()
  await page.getByRole('button', { name: /Switch workspace/ }).click()
  await expect(page.getByRole('menuitem', { name: /Harbour Training Ltd/ }).or(page.getByRole('link', { name: /Harbour Training Ltd/ })).first()).toBeVisible()
  await expect(page.getByText('ZZ Training Co')).toHaveCount(0)
})

for (const [name, profile, before] of [
  ['the saved profile comes back', undefined, 'Kenya'],
  ['a profile that was never saved is empty again', () => ({ json: [] }), ''],
] as const) {
  test(`organization page: discarding edits: ${name}`, async ({ page }) => {
    await platform(page, profile ? { rpc: { organization_profile: profile } } : {})
    await page.goto(`/admin/organizations/${ORG.id}?tab=details`)
    await page.getByLabel('Country').fill('Wrong')
    await page.getByRole('button', { name: 'Discard' }).click()
    await expect(page.getByLabel('Country')).toHaveValue(before)
    await expect(page.getByText('Changes discarded.')).toBeVisible()
  })
}

test('one breadcrumb, in the header on desktop and above the title on a phone, back in place after leaving', async ({ page }) => {
  await platform(page)
  const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' })
  await page.goto(`/admin/requests/${REQ_ID}`)
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
  await expect(crumbs).toHaveCount(1)
  await expect(page.getByRole('banner').getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Workspace requests')
  await expect(crumbs.locator('[aria-current="page"]')).toHaveText(REQUEST.organization_name)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(crumbs).toHaveCount(1)
  await expect(page.getByRole('main').getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Workspace requests' })).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 800 })
  await crumbs.getByRole('link', { name: 'Workspace requests' }).click()
  await expect(page).toHaveURL(/\/admin\/requests$/)
  // The list page's own trail is back: nothing of the request stays in the header.
  await expect(crumbs).toHaveCount(1)
  await expect(crumbs).not.toContainText(REQUEST.organization_name)
})

test('request review: leaving with unsaved notes asks first, and staying keeps them', async ({ page }) => {
  await platform(page)
  await page.goto(`/admin/requests/${REQ_ID}`)
  await page.getByRole('radio', { name: 'Approve' }).check()
  const note = page.getByRole('form', { name: 'Approve' }).getByLabel('What you checked')
  await note.fill('Registry checked.')
  const back = page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Workspace requests' })
  await back.click()
  await confirmIn(page, 'Keep editing')
  await expect(note).toHaveValue('Registry checked.')
  await back.click()
  await confirmIn(page, 'Leave without saving')
  await expect(page).toHaveURL(/\/admin\/requests$/)
})

test('request review: a failed refresh keeps the page and the question being written', async ({ page }) => {
  let started = false
  await platform(page, {
    rpc: {
      organization_request_detail: () => (started ? FAIL : { json: [{ ...REQUEST, status: 'new' }] }),
      start_organization_request_review: () => {
        started = true
        return { json: null }
      },
    },
  })
  await page.goto(`/admin/requests/${REQ_ID}`)
  await page.getByRole('button', { name: 'Ask for more information' }).click()
  const question = page.getByLabel('What you need from the applicant')
  await question.fill('Please send the registration number.')
  await page.getByRole('button', { name: 'Start review' }).click()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await expect(question).toHaveValue('Please send the registration number.')
})

test('request review: a document that opens does not claim the browser blocked it', async ({ page, context }) => {
  await context.route('https://signed.example.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>ZZ document</title>' }))
  await platform(page, { functions: { 'organisation-request': () => ({ json: { url: 'https://signed.example.test/doc', expiresAt: FUTURE } }) } })
  await page.goto(`/admin/requests/${REQ_ID}`)
  const popup = page.waitForEvent('popup')
  await page.getByRole('button', { name: 'View registration.pdf' }).click()
  const tab = await popup
  await expect(tab).toHaveTitle('ZZ document')
  expect(await tab.evaluate(() => window.opener === null)).toBe(true)
  await expect(page.getByRole('button', { name: 'View registration.pdf' })).toBeEnabled()
  await expect(page.getByText('Your browser blocked the new tab.')).toHaveCount(0)
})

/* ---------------------------------------------------------------- organisation side */

const course = (n: number, status: 'draft' | 'published' | 'archived', quizzes = false) => ({
  id: `00000000-0000-4000-8000-0000000010${String(n).padStart(2, '0')}`, org_id: ORG.id, owner_type: 'organization', title: `ZZ Course ${String(n).padStart(2, '0')}`, slug: `zz-${n}`,
  summary: '', thumbnail_path: null, status, visibility: 'organization', enrollment_policy: 'assigned', publication_requested_at: null, published_at: null,
  course_staff: [{ user_id: USER.id }],
  course_modules: [{ id: `m${n}`, title: 'Week one', position: 0, lessons: quizzes ? ['a', 'b'].map((k, i) => ({
    id: `l${k}`, title: 'Check your understanding', type: 'quiz', position: i, is_preview: false, preview_requested_at: null, lesson_contents: [], lesson_resources: [], quizzes: [{ id: `q${k}` }],
  })) : [] }],
})

async function organisation(page: Page, courses: unknown[], rpc: Record<string, Handler> = {}) {
  await signIn(page)
  return mockSupabase(page, {
    tables: {
      ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'org_admin' }, { role: 'instructor' }], organizations: ORG }]),
      courses: ({ url }) => {
        const id = url.searchParams.get('id')?.replace(/^eq\./, '')
        return { json: id ? (courses as Array<{ id: string }>).filter((c) => c.id === id) : courses }
      },
    },
    rpc: { course_learning_summary: () => ({ json: [] }), course_people: () => ({ json: [] }), course_learners: () => ({ json: [] }), lesson_caption_status: () => ({ json: [] }), ...rpc },
  })
}

test('Studio course list: search by title, filter by status, and a page at a time', async ({ page }) => {
  await organisation(page, [...Array.from({ length: 11 }, (_, n) => course(n + 1, 'published')), course(12, 'draft')])
  await page.goto('/o/abc/teach/courses')
  const rows = page.getByRole('table').getByRole('row')
  await expect(rows).toHaveCount(11) // the heading and ten courses
  await page.getByRole('navigation', { name: 'Courses' }).getByRole('button', { name: /Next/ }).click()
  await expect(rows).toHaveCount(3)
  await page.getByLabel('Search by title').fill('course 07')
  await expect(rows).toHaveCount(2)
  await page.getByLabel('Search by title').fill('')
  await page.getByRole('tab', { name: /Drafts/ }).click()
  await expect(rows).toHaveCount(2)
  await expect(page.getByRole('table')).toContainText('ZZ Course 12')
  // An empty tab is not a failed search, and says so differently.
  await page.getByRole('tab', { name: /Archived/ }).click()
  await expect(page.getByText('No courses here')).toBeVisible()
  await page.getByLabel('Search by title').fill('nothing like this')
  await expect(page.getByText('No courses match')).toBeVisible()
})

test('Learners: two quizzes with the same title each keep their own results', async ({ page }) => {
  const clashes: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().includes('same key')) clashes.push(m.text())
  })
  await organisation(page, [course(1, 'published', true)], {
    quiz_results: ({ body }) => ({ json: [{ user_id: 'u1', display_name: `ZZ ${(body as { p_quiz: string }).p_quiz}`, attempts: 1, best_score: 80, passed: true, last_submitted_at: null }] }),
  })
  await page.goto('/o/abc/teach/learners')
  await page.getByRole('tab', { name: /^Quiz results/ }).click()
  await expect(page.getByText('ZZ qa')).toBeVisible()
  await expect(page.getByText('ZZ qb')).toHaveCount(0)
  await page.getByLabel('Quiz', { exact: true }).selectOption({ index: 1 })
  await expect(page.getByText('ZZ qb')).toBeVisible()
  await expect(page.getByText('ZZ qa')).toHaveCount(0)
  expect(clashes).toEqual([])
})

test('Members: while one change is being saved, another cannot be sent', async ({ page }) => {
  await organisation(page, [], {
    organization_members: () => ({ json: [{ user_id: 'u2', full_name: 'ZZ Member', email: 'member@zz-test.example', roles: ['learner'], member_since: '2026-10-01T00:00:00Z' }] }),
    organization_suspended_members: () => ({ json: [] }),
    grant_org_role: () => ({ json: null }),
  })
  await page.route('**/rpc/grant_org_role', async (route) => {
    await new Promise((r) => setTimeout(r, 1500))
    await route.fallback()
  })
  await page.goto('/o/abc/manage/members')
  await chooseAction(page, 'Actions for ZZ Member', 'Change role…')
  const dialog = page.getByRole('dialog', { name: /ZZ Member/ })
  await dialog.getByRole('checkbox', { name: /^Instructor/ }).check()
  await dialog.getByRole('button', { name: /^Save/ }).click()
  await expect(dialog.getByRole('button', { name: /^Save/ })).toBeDisabled()
  await expect(page.getByText('ZZ Member is now a Learner and an Instructor.')).toBeVisible()
  await expect(dialog).toHaveCount(0)
})

/* WP-8 (0044): an admin sees who is suspended and gives access back. */
const person = (id: string, name: string, roles: string[]) => ({ user_id: id, full_name: name, email: `${id}@zz-test.example`, roles })
const member = { ...person('u2', 'ZZ Member', ['learner']), member_since: '2026-10-01T00:00:00Z' }

test('Members: a suspended member is listed, and lifting the suspension asks first and gives access back', async ({ page }) => {
  const suspended = { ...person('u3', 'ZZ Paused', ['learner', 'instructor']), suspended_since: '2026-12-01T00:00:00Z' }
  let lifted = false
  const mock = await organisation(page, [], {
    organization_members: () => ({ json: lifted ? [member, { ...suspended, member_since: '2026-10-01T00:00:00Z' }] : [member] }),
    organization_suspended_members: () => ({ json: [...(lifted ? [] : [suspended]), { ...person('u4', 'ZZ Paused Admin', ['org_admin']), suspended_since: '2026-12-02T00:00:00Z' }] }),
    set_membership_status: () => {
      lifted = true
      return { json: null }
    },
  })
  await page.goto('/o/abc/manage/members')
  await expect(page.getByRole('row', { name: /ZZ Member/ })).toBeVisible()
  await expect(page.getByRole('table')).not.toContainText('ZZ Paused')
  await page.getByLabel('Status', { exact: true }).selectOption('suspended')
  const row = page.getByRole('row').filter({ hasText: 'u3@zz-test.example' })
  const admin = page.getByRole('row').filter({ hasText: 'u4@zz-test.example' })
  await expect(row).toContainText('1 Dec 2026')
  await expect(admin).toContainText('Only AQS can change')
  await expect(admin.getByRole('button')).toHaveCount(0)
  const lift = row.getByRole('button', { name: 'Lift suspension of ZZ Paused' })
  await lift.click()
  const dialog = page.getByRole('dialog', { name: 'Lift the suspension of ZZ Paused?' })
  await expect(dialog).toContainText('Learner and Instructor')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(mock.calls.filter((c) => c.name === 'set_membership_status')).toEqual([])
  await lift.click()
  await dialog.getByRole('button', { name: 'Lift suspension' }).click()
  await expect(page.getByText('ZZ Paused is a member again.')).toBeVisible()
  expect(mock.calls.filter((c) => c.name === 'set_membership_status').map((c) => c.body)).toEqual([{ p_org: ORG.id, p_user: 'u3', p_status: 'active' }])
  await expect(row).toHaveCount(0)
  await page.getByLabel('Status', { exact: true }).selectOption('active')
  await expect(row).toBeVisible()
})

test('Members: suspending says where to undo it; before the database has the list, the page works as it did', async ({ page }) => {
  let present = true
  await organisation(page, [], {
    organization_members: () => ({ json: [member] }),
    organization_suspended_members: () => (present ? { json: [] } : { status: 404, json: { code: 'PGRST202', message: 'Could not find the function' } }),
  })
  await page.goto('/o/abc/manage/members')
  await page.getByLabel('Status', { exact: true }).selectOption('suspended')
  await expect(page.getByText('Nobody is suspended')).toBeVisible()
  await page.getByLabel('Status', { exact: true }).selectOption('active')
  await chooseAction(page, 'Actions for ZZ Member', 'Suspend…')
  await expect(page.getByRole('dialog')).toContainText('You can lift the suspension later: choose Suspended in the list of members.')
  present = false
  await page.reload()
  await expect(page.getByRole('row', { name: /ZZ Member/ })).toBeVisible()
  await expect(page.getByLabel('Status', { exact: true })).toHaveCount(0)
})
