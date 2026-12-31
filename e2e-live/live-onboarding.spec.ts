import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { FAKE_START_TOKEN, mockSupabase, sessionTables, signIn, USER, type Handler, type Mock } from './mock-supabase.js'
import { settleAnimations } from '../e2e/settle-animations.js'

// Organisation onboarding (WP3, migration 0021 and the organisation-request Edge Function; extended by
// 0025, WS-ONBOARD 23 November 2026), against the MOCKED Supabase API: the public request with its
// review step and documents, the Platform Admin review (documents, history, more information), approval
// that activates the workspace (C2), its profile, and the proposed administrators. These tests prove the screens call the
// right function with the right arguments and handle its answers; the rules themselves (who may do
// what, validation, rate limits, one draft per approval) are proved by the database tests
// (supabase/tests/database/095_organization_data.test.sql) and the function tests. Synthetic data only.

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const REQ_ID = '00000000-0000-4000-8000-00000000f001'
const NEW_ORG_ID = '00000000-0000-4000-8000-00000000f0b1'

const ROW = {
  id: REQ_ID,
  reference: 'REQ-F001AB',
  organization_name: 'ZZ Test Training Co',
  organization_type: 'company',
  country: 'Kenya',
  learner_range: '26-100',
  status: 'new',
  submitted_at: '2026-11-10T08:00:00Z',
  org_id: null as string | null,
}

const DETAIL = {
  ...ROW,
  website: 'https://zz-test.example',
  contact_name: 'Test Contact',
  contact_email: 'contact@zz-test.example',
  contact_role: 'Head of training',
  contact_phone: null,
  training_needs: 'Safety induction for new staff.',
  wants_domain_admission: true,
  email_domain: 'zz-test.example',
  proposed_admin_emails: ['admin.one@zz-test.example', 'admin.two@zz-test.example'],
  organization_description: 'ZZ A fictional training company.',
  address: 'ZZ 1 Test Street, Nairobi',
  representative_name: 'Test Contact',
  representative_title: 'Director',
  proposed_admins: [
    { name: 'Admin One', email: 'admin.one@zz-test.example' },
    { name: null, email: 'admin.two@zz-test.example' },
  ],
  terms_version: 'terms-2026-11-15',
  terms_accepted_at: '2026-11-10T08:00:00Z',
  review_started_by_name: null as string | null,
  review_started_at: null as string | null,
  decided_by_name: null as string | null,
  decided_at: null as string | null,
  decision_note: null as string | null,
}

const PROFILE = {
  organization_type: 'company',
  country: 'Kenya',
  website: 'https://zz-test.example',
  contact_name: 'Test Contact',
  contact_email: 'contact@zz-test.example',
  updated_at: '2026-11-10T09:00:00Z',
}

const axe = async (page: Page) => {
  await settleAnimations(page)
  const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
}

async function fillValid(page: Page) {
  await page.getByLabel('Organization name').fill('ZZ Test Training Co')
  await page.getByLabel('Type of organization').selectOption('company')
  await page.getByLabel('Country').fill('Kenya')
  await page.getByLabel('Full name').fill('Test Contact')
  await page.getByLabel('Work email').fill('contact@zz-test.example')
  await page.getByLabel('Your role').fill('Head of training')
  await page.getByLabel('Number of learners').selectOption('26-100')
  await page.getByRole('radio', { name: 'Yes' }).check()
  await page.getByLabel("Your organization's email domain").fill('zz-test.example')
  await page.getByLabel('Administrator 1 email').fill('admin.one@zz-test.example')
  // 0025 (A5): the new required answers.
  await page.getByLabel('About your organization').fill('ZZ A fictional training company.')
  await page.getByLabel('Address', { exact: true }).fill('ZZ 1 Test Street, Nairobi')
  await page.getByLabel("Representative's name").fill('Test Contact')
  await page.getByLabel("Representative's job title").fill('Director')
  await page.getByLabel('Administrator 1 name').fill('Admin One')
  await page.getByRole('checkbox', { name: /I accept the Terms of Use/ }).check()
}

/** 0025: answers are checked on a review step before anything is sent. */
async function reviewAndSend(page: Page) {
  await page.getByRole('button', { name: 'Review request' }).click()
  await expect(page.getByRole('heading', { name: 'Check your request' })).toBeFocused()
  await page.getByRole('button', { name: 'Send request' }).click()
}

/* ---------------------------------------------------------------- Public request */

test.describe('request a workspace (public, signed out)', () => {
  test('sends the request to the organisation-request function and shows the reference', async ({ page }) => {
    const mock = await mockSupabase(page, { functions: { 'organisation-request': () => ({ json: { reference: 'REQ-F001AB' } }) } })
    await page.goto('/request-workspace')
    await expect(page.getByText(/Development preview/)).toHaveCount(0)
    await fillValid(page)
    await page.getByRole('button', { name: 'Review request' }).click()
    const review = page.getByRole('region', { name: 'Check your request' })
    await expect(review).toContainText('ZZ 1 Test Street, Nairobi')
    await expect(review).toContainText('Admin One (admin.one@zz-test.example)')
    expect(mock.calls.filter((c) => c.kind === 'functions')).toHaveLength(0)
    await page.getByRole('button', { name: 'Send request' }).click()
    await expect(page.getByRole('heading', { name: 'Request received' })).toBeFocused()
    await expect(page.getByText('REQ-F001AB')).toBeVisible()

    const calls = mock.calls.filter((c) => c.kind === 'functions')
    expect(calls).toHaveLength(1)
    const body = calls[0].body as Record<string, unknown>
    expect(body).toMatchObject({
      organization_name: 'ZZ Test Training Co',
      organization_type: 'company',
      country: 'Kenya',
      website: null,
      contact_email: 'contact@zz-test.example',
      learner_range: '26-100',
      wants_domain_admission: true,
      email_domain: 'zz-test.example',
      proposed_admin_emails: ['admin.one@zz-test.example'],
      proposed_admins: [{ name: 'Admin One', email: 'admin.one@zz-test.example' }],
      organization_description: 'ZZ A fictional training company.',
      address: 'ZZ 1 Test Street, Nairobi',
      representative_name: 'Test Contact',
      representative_title: 'Director',
      terms_accepted: true,
      company_fax: '',
    })
    // UAT-D01: the server's start token is sent, never the device's clock.
    expect(body.start_token).toBe(`${FAKE_START_TOKEN}-1`)
    expect(body).not.toHaveProperty('started_at')
    // Only the function was called: the page itself writes nothing to any table or database function.
    expect(mock.calls.filter((c) => c.kind !== 'functions')).toEqual([])
  })

  // UAT-D01 (audit of 24 December 2026): the form's start time is the server's signed token, so a device
  // clock running fast or slow cannot turn a real request into a silent decoy.
  test('D01: a device clock three hours fast still sends the server start token, and only a returned reference is confirmed', async ({ page }) => {
    await page.addInitScript(() => {
      const real = Date.now.bind(Date)
      Date.now = () => real() + 3 * 60 * 60 * 1000
    })
    const mock = await mockSupabase(page, { functions: { 'organisation-request': () => ({ json: { reference: 'REQ-F001AB' } }) } })
    await page.goto('/request-workspace')
    await expect.poll(() => mock.starts).toBe(1) // asked for once, when the page opens
    await fillValid(page)
    await reviewAndSend(page)
    await expect(page.getByRole('heading', { name: 'Request received' })).toBeFocused({ timeout: 10_000 })
    const sent = mock.calls.filter((c) => c.kind === 'functions')
    expect(sent).toHaveLength(1)
    expect((sent[0].body as Record<string, unknown>).start_token).toBe(`${FAKE_START_TOKEN}-1`)
    expect(sent[0].body).not.toHaveProperty('started_at')
  })

  test('D01: if the start token could not be fetched, Send fetches one, waits the minimum, then sends', async ({ page }) => {
    const mock = await mockSupabase(page, { functions: { 'organisation-request': () => ({ json: { reference: 'REQ-F001AB' } }) } })
    let failFirst = true
    mock.startToken = () => (failFirst ? ((failFirst = false), { status: 503, json: { error: { kind: 'unavailable', message: 'down' } } }) : undefined)
    await page.goto('/request-workspace')
    await expect.poll(() => mock.starts).toBe(1)
    await fillValid(page)
    await page.getByRole('button', { name: 'Review request' }).click()
    const pressed = Date.now()
    await page.getByRole('button', { name: 'Send request' }).click()
    await expect(page.getByRole('heading', { name: 'Request received' })).toBeFocused({ timeout: 10_000 })
    expect(mock.starts).toBe(2)
    const sent = mock.calls.filter((c) => c.kind === 'functions')
    expect(sent).toHaveLength(1)
    expect((sent[0].body as Record<string, unknown>).start_token).toBe(`${FAKE_START_TOKEN}-2`)
    expect(Date.now() - pressed).toBeGreaterThanOrEqual(4000) // the server's minimum, by the page's own monotonic clock
  })

  test('D01: no start token at all -> nothing is sent and no confirmation appears; the answers are kept', async ({ page }) => {
    const mock = await mockSupabase(page, { functions: { 'organisation-request': () => ({ json: { reference: 'REQ-F001AB' } }) } })
    mock.startToken = () => ({ status: 503, json: { error: { kind: 'unavailable', message: 'down' } } })
    await page.goto('/request-workspace')
    await fillValid(page)
    await reviewAndSend(page)
    await expect(page.getByText("Your request couldn't be sent right now. Please try again in a few minutes. Your answers are still here.")).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Request received' })).toHaveCount(0)
    expect(mock.calls.filter((c) => c.kind === 'functions')).toHaveLength(0)
    await page.getByRole('button', { name: 'Edit answers' }).click()
    await expect(page.getByLabel('Country')).toHaveValue('Kenya')
  })

  test('D01: after a refused send the page fetches a new start token, and the next send uses it', async ({ page }) => {
    let refuse = true
    const mock = await mockSupabase(page, {
      functions: {
        'organisation-request': () =>
          refuse
            ? ((refuse = false), { status: 400, json: { error: { kind: 'invalid', message: 'This page was open for a long time. Please send your request again. If it still does not send, reload the page.' } } })
            : { json: { reference: 'REQ-F001AB' } },
      },
    })
    await page.goto('/request-workspace')
    await fillValid(page)
    await reviewAndSend(page)
    await expect(page.getByText('This page was open for a long time. Please send your request again.', { exact: false })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Request received' })).toHaveCount(0)
    await expect.poll(() => mock.starts).toBe(2)
    await page.getByRole('button', { name: 'Send request' }).click()
    await expect(page.getByRole('heading', { name: 'Request received' })).toBeFocused({ timeout: 10_000 })
    const sent = mock.calls.filter((c) => c.kind === 'functions').map((c) => (c.body as Record<string, unknown>).start_token)
    expect(sent).toEqual([`${FAKE_START_TOKEN}-1`, `${FAKE_START_TOKEN}-2`])
  })

  test('a field the server refuses is shown against that field', async ({ page }) => {
    await mockSupabase(page, {
      functions: { 'organisation-request': () => ({ status: 400, json: { error: { kind: 'invalid', message: 'contact_email: use a work email address that can receive mail' } } }) },
    })
    await page.goto('/request-workspace')
    await fillValid(page)
    await reviewAndSend(page)
    const summary = page.getByRole('alert').filter({ hasText: 'Please check' })
    await expect(summary.getByRole('link')).toHaveText(['Use a work email address that can receive mail'])
    await expect(page.getByLabel('Work email')).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByLabel('Organization name')).toHaveValue('ZZ Test Training Co')
  })

  test('when the service is unavailable the answers are kept and the person is told to retry', async ({ page }) => {
    await mockSupabase(page, { functions: { 'organisation-request': () => ({ status: 503, json: { error: { kind: 'unavailable', message: 'unavailable' } } }) } })
    await page.goto('/request-workspace')
    await fillValid(page)
    await reviewAndSend(page)
    await expect(page.getByText("Your request couldn't be sent right now. Please try again in a few minutes. Your answers are still here.")).toBeVisible()
    await expect(page.getByLabel('Country')).toHaveValue('Kenya')
  })

  test('OD-14: the review step shows the security check and sends its token with the request', async ({ page }) => {
    const mock = await mockSupabase(page, { functions: { 'organisation-request': () => ({ json: { reference: 'REQ-F001AB' } }) } })
    await page.goto('/request-workspace')
    await fillValid(page)
    // Cloudflare's script loads only on the review step, never while the person fills in the form.
    await expect(page.getByTestId('turnstile')).toHaveCount(0)
    await page.getByRole('button', { name: 'Review request' }).click()
    const review = page.getByRole('region', { name: 'Check your request' })
    await expect(review.getByRole('heading', { name: 'Security check' })).toBeVisible()
    const check = review.getByTestId('turnstile')
    await expect(check).toHaveAttribute('data-sitekey', '1x00000000000000000000AA')
    await expect(check).toHaveAttribute('data-action', 'request_workspace')
    await expect(page.getByRole('button', { name: 'Send request' })).toBeEnabled()
    await page.getByRole('button', { name: 'Send request' }).click()
    await expect(page.getByText('REQ-F001AB')).toBeVisible()
    const body = mock.calls.filter((c) => c.kind === 'functions')[0].body as Record<string, unknown>
    expect(body.challenge_token).toBe('test-turnstile-token-1')
  })

  test('OD-14: Send waits while Cloudflare has not passed the browser, and says what to do', async ({ page }) => {
    await page.addInitScript(() => {
      ;(window as unknown as { __turnstileMode: string }).__turnstileMode = 'error'
    })
    const mock = await mockSupabase(page, { functions: { 'organisation-request': () => ({ json: { reference: 'REQ-F001AB' } }) } })
    await page.goto('/request-workspace')
    await fillValid(page)
    await page.getByRole('button', { name: 'Review request' }).click()
    await expect(page.getByText("The security check didn't pass. Reload the page and try again. If it still fails, try another browser or your phone.")).toBeVisible()
    await expect(page.getByRole('button', { name: 'Send request' })).toBeDisabled()
    expect(mock.calls.filter((c) => c.kind === 'functions')).toHaveLength(0)
  })

  test('OD-14: if Cloudflare\'s script cannot load, Send waits and the connection message is shown', async ({ page }) => {
    const mock = await mockSupabase(page, { functions: { 'organisation-request': () => ({ json: { reference: 'REQ-F001AB' } }) } })
    await page.route('https://challenges.cloudflare.com/**', (route) => route.abort())
    await page.goto('/request-workspace')
    await fillValid(page)
    await page.getByRole('button', { name: 'Review request' }).click()
    await expect(page.getByText("The security check couldn't load. Check your internet connection, then reload the page.")).toBeVisible()
    await expect(page.getByRole('button', { name: 'Send request' })).toBeDisabled()
    expect(mock.calls.filter((c) => c.kind === 'functions')).toHaveLength(0)
  })

  test('OD-14: a refused security check is explained and a fresh check (new token) is used for the next send', async ({ page }) => {
    let calls = 0
    const mock = await mockSupabase(page, {
      functions: {
        'organisation-request': () =>
          ++calls === 1
            ? { status: 400, json: { error: { kind: 'invalid', message: "The security check didn't work. Please complete the security check again, then send your request. If you can't see a security check, reload the page." } } }
            : { json: { reference: 'REQ-F001AB' } },
      },
    })
    await page.goto('/request-workspace')
    await fillValid(page)
    await reviewAndSend(page)
    await expect(page.getByText(/The security check didn't work/)).toBeVisible()
    await page.getByRole('button', { name: 'Send request' }).click()
    await expect(page.getByText('REQ-F001AB')).toBeVisible()
    const tokens = mock.calls.filter((c) => c.kind === 'functions').map((c) => (c.body as Record<string, unknown>).challenge_token)
    expect(tokens).toEqual(['test-turnstile-token-1', 'test-turnstile-token-2'])
  })

  test('too many requests from one network is explained', async ({ page }) => {
    await mockSupabase(page, {
      functions: { 'organisation-request': () => ({ status: 429, json: { error: { kind: 'rule', message: 'Too many requests from this network. Please try again later.' } } }) },
    })
    await page.goto('/request-workspace')
    await fillValid(page)
    await reviewAndSend(page)
    await expect(page.getByText('Too many requests from this network. Please try again later.')).toBeVisible()
  })

  test('documents travel with the request as multipart form data; a wrong type is caught first', async ({ page }) => {
    const mock = await mockSupabase(page, { functions: { 'organisation-request': () => ({ json: { reference: 'REQ-F001AB', documentsStored: 1, documentsFailed: 0 } }) } })
    await page.goto('/request-workspace')
    await fillValid(page)
    await page.locator('#req-documents').setInputFiles({ name: 'notes.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') })
    await page.getByRole('button', { name: 'Review request' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'Please check' }).getByRole('link')).toHaveText(['notes.gif is not a PDF, PNG or JPEG file.'])
    await page.getByRole('button', { name: 'Remove notes.gif' }).click()
    await page.locator('#req-documents').setInputFiles({ name: 'registration.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 ZZ') })
    await expect(page.getByRole('list', { name: 'Attached documents' })).toContainText('registration.pdf')
    await reviewAndSend(page)
    await expect(page.getByText('REQ-F001AB')).toBeVisible()
    const call = mock.calls.find((c) => c.kind === 'functions')
    const raw = String(call?.body ?? '')
    expect(raw).toContain('name="request"')
    expect(raw).toContain('name="documents"; filename="registration.pdf"')
    expect(raw).toContain('"organization_name":"ZZ Test Training Co"')
  })

  test('Send request sends once, even when pressed twice', async ({ page }) => {
    const mock = await mockSupabase(page, { functions: { 'organisation-request': () => ({ json: { reference: 'REQ-F001AB' } }) } })
    await page.goto('/request-workspace')
    await fillValid(page)
    await page.getByRole('button', { name: 'Review request' }).click()
    await page.getByRole('button', { name: 'Send request' }).dblclick()
    await expect(page.getByText('REQ-F001AB')).toBeVisible()
    expect(mock.calls.filter((c) => c.kind === 'functions')).toHaveLength(1)
  })

  test('Edit answers goes back to the form with every answer kept', async ({ page }) => {
    await mockSupabase(page)
    await page.goto('/request-workspace')
    await fillValid(page)
    await page.getByRole('button', { name: 'Review request' }).click()
    await page.getByRole('button', { name: 'Edit answers' }).click()
    await expect(page.getByLabel('Address', { exact: true })).toHaveValue('ZZ 1 Test Street, Nairobi')
    await expect(page.getByRole('checkbox', { name: /I accept the Terms of Use/ })).toBeChecked()
  })

  test('Get started in the header opens the chooser, which leads to the form', async ({ page }) => {
    await mockSupabase(page, { tables: { courses: () => ({ json: [] }) } })
    await page.goto('/')
    await page.getByRole('banner').getByRole('link', { name: 'Get started' }).first().click()
    await expect(page).toHaveURL(/\/get-started$/)
    await page.getByRole('main').getByRole('link', { name: 'Request a workspace' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Bring AQS E-Learning to your organization' })).toBeVisible()
  })
})

/* ---------------------------------------------------------------- Platform Admin review */

type State = { status: 'new' | 'in_review' | 'more_info_requested' | 'approved' | 'declined'; orgId: string | null }

const DOCS = [
  { id: '00000000-0000-4000-8000-00000000d0c1', file_name: 'registration.pdf', content_type: 'application/pdf', size_bytes: 20480, uploaded: true, created_at: '2026-11-10T08:00:00Z' },
  { id: '00000000-0000-4000-8000-00000000d0c2', file_name: 'logo.png', content_type: 'image/png', size_bytes: 2048, uploaded: false, created_at: '2026-11-10T08:00:00Z' },
]

async function asPlatformAdmin(page: Page, state: State, extra: { rpc?: Record<string, Handler>; tables?: Record<string, Handler> } = {}): Promise<Mock> {
  await signIn(page)
  const detail = () => ({
    ...DETAIL,
    status: state.status,
    org_id: state.orgId,
    review_started_by_name: state.status === 'new' ? null : 'Ada Learner',
    review_started_at: state.status === 'new' ? null : '2026-11-10T09:00:00Z',
    decided_by_name: state.status === 'approved' || state.status === 'declined' ? 'Ada Learner' : null,
    decided_at: state.status === 'approved' || state.status === 'declined' ? '2026-11-10T10:00:00Z' : null,
    decision_note: state.status === 'approved' ? 'Website and phone call checked.' : state.status === 'declined' ? 'Could not confirm the organization.' : null,
    applicant_reason: state.status === 'declined' ? 'We could not confirm the organization is registered.' : null,
  })
  return mockSupabase(page, {
    tables: {
      ...sessionTables(),
      platform_admins: () => ({ json: [{ user_id: USER.id }] }),
      ...extra.tables,
    },
    rpc: {
      organization_requests: ({ body }) => {
        const wanted = (body as { p_status?: string })?.p_status
        const row = { ...ROW, status: state.status, org_id: state.orgId }
        return { json: !wanted || wanted === state.status ? [row] : [] }
      },
      organization_request_detail: () => ({ json: [detail()] }),
      organization_request_history: () => ({
        json: [
          { occurred_at: '2026-11-10T08:00:00Z', event: 'submitted', from_status: null, to_status: 'new', actor_name: null, note: null },
          ...(state.status === 'new' ? [] : [{ occurred_at: '2026-11-10T09:00:00Z', event: 'review_started', from_status: 'new', to_status: 'in_review', actor_name: 'Ada Learner', note: null }]),
        ],
      }),
      organization_request_documents: () => ({ json: DOCS }),
      request_more_information: () => {
        state.status = 'more_info_requested'
        return { json: null }
      },
      start_organization_request_review: () => {
        state.status = 'in_review'
        return { json: null }
      },
      decline_organization_request: () => {
        state.status = 'declined'
        return { json: null }
      },
      approve_organization_request: () => {
        state.status = 'approved'
        state.orgId = NEW_ORG_ID
        return { json: NEW_ORG_ID }
      },
      ...extra.rpc,
    },
  })
}

test.describe('workspace requests (Platform Admin)', () => {
  test('the queue lists new requests without contact details and opens one', async ({ page }) => {
    await asPlatformAdmin(page, { status: 'new', orgId: null })
    await page.goto('/admin')
    await page.getByRole('navigation').getByRole('link', { name: 'Workspace requests' }).first().click()
    await expect(page).toHaveURL(/\/admin\/requests$/)
    const table = page.getByRole('table', { name: 'Workspace requests' })
    await expect(table.getByRole('row', { name: /ZZ Test Training Co/ })).toContainText('REQ-F001AB')
    await expect(table.getByText(/@/)).toHaveCount(0)
    await page.getByRole('tab', { name: 'Declined' }).click()
    await expect(page.getByText('Nothing here')).toBeVisible()
    await page.getByRole('tab', { name: 'New' }).click()
    await page.getByRole('link', { name: 'Open ZZ Test Training Co' }).click()
    await expect(page).toHaveURL(`/admin/requests/${REQ_ID}`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('ZZ Test Training Co')
    await expect(page.getByTestId('domain-signal')).toHaveText('The work email and the website share a domain. This is a sign, not proof.')
  })

  test('a question typed before the review starts is still there afterwards; once sent, the form closes', async ({ page }) => {
    const state: State = { status: 'new', orgId: null }
    await asPlatformAdmin(page, state)
    await page.goto(`/admin/requests/${REQ_ID}`)
    await page.getByRole('button', { name: 'Ask for more information' }).click()
    await page.getByLabel('What you need from the applicant').fill('ZZ Which country is the head office in?')
    await page.getByRole('button', { name: 'Start review' }).click()
    await expect(page.getByText('Review started. You can now approve or decline the request.')).toBeVisible()
    await expect(page.getByLabel('What you need from the applicant')).toHaveValue('ZZ Which country is the head office in?')
    await page.getByRole('button', { name: 'Send the question' }).click()
    await expect(page.getByRole('button', { name: 'Resume review' })).toBeVisible()
    await expect(page.getByLabel('What you need from the applicant')).toHaveCount(0)
  })

  // 0025 (C2): CHANGED ASSERTIONS. Approval activates the workspace and invites the administrators
  // (in the database, in one transaction); the screen calls approve_organization_request once and
  // nothing else (was: "one draft organisation … nothing is sent").
  test('start review, then approve: the workspace is activated and opened; the page itself writes nothing else', async ({ page }) => {
    const state: State = { status: 'new', orgId: null }
    const mock = await asPlatformAdmin(page, state, {
      tables: {
        organizations: () => ({ json: [{ id: NEW_ORG_ID, name: 'ZZ Test Training Co', slug: 'zz-test-training-co', status: 'active', created_at: '2026-11-10T10:00:00Z', activated_at: '2026-11-10T10:00:00Z', suspended_at: null }] }),
        organization_memberships: () => ({ json: [] }),
        invitations: () => ({ json: [] }),
      },
      rpc: {
        platform_report: () => ({ json: [] }),
        organization_profile: () => ({ json: [PROFILE] }),
      },
    })
    await page.goto(`/admin/requests/${REQ_ID}`)
    await expect(page.getByRole('radio', { name: 'Approve' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Start review' }).click()
    await expect(page.getByText('Review started. You can now approve or decline the request.')).toBeVisible()
    expect(mock.calls.find((c) => c.name === 'start_organization_request_review')?.body).toEqual({ p_id: REQ_ID })

    await page.getByRole('radio', { name: 'Approve' }).check()
    const approve = page.getByRole('form', { name: 'Approve' })
    await expect(approve.getByLabel('Workspace name')).toHaveValue('ZZ Test Training Co')
    await expect(approve.getByLabel('Web address')).toHaveValue('zz-test-training-co')
    // What was checked is required.
    await expect(approve).toContainText('Creates an active workspace and invites admin.one@zz-test.example, admin.two@zz-test.example as Organization Admin.')
    await approve.getByRole('button', { name: 'Approve and activate' }).click()
    await expect(approve.getByText('Record what you checked before approving.')).toBeVisible()
    expect(mock.calls.filter((c) => c.name === 'approve_organization_request')).toHaveLength(0)

    await approve.getByLabel('What you checked').fill('Website and phone call checked.')
    await approve.getByRole('button', { name: 'Approve and activate' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Approve and activate ZZ Test Training Co?')
    await expect(dialog).toContainText('invites 2 people as Organization Admin: admin.one@zz-test.example, admin.two@zz-test.example')
    await dialog.getByRole('button', { name: 'Approve and activate' }).click()

    await expect(page).toHaveURL(`/admin/organizations/${NEW_ORG_ID}`)
    await expect(page.getByText('The workspace is active. Its Organization Admin invitations are under People; each person becomes an admin by accepting with Google.')).toBeVisible()
    const approvals = mock.calls.filter((c) => c.name === 'approve_organization_request')
    expect(approvals).toHaveLength(1)
    expect(approvals[0].body).toEqual({ p_id: REQ_ID, p_name: 'ZZ Test Training Co', p_slug: 'zz-test-training-co', p_note: 'Website and phone call checked.' })
    // The screen made no other write: the database did the activation and invitations in one transaction.
    expect(mock.calls.filter((c) => c.kind === 'functions')).toEqual([])
    expect(mock.calls.filter((c) => c.method !== 'GET' && /invitation|set_organization_status|create_organization$/.test(c.name))).toEqual([])
    expect(mock.calls.filter((c) => c.kind === 'tables' && c.method !== 'GET')).toEqual([])
  })

  // A4 (CHANGED ASSERTION, 25 Nov): the decline form now has two required fields: the reason sent to the
  // applicant and the internal note (was: one "Reason (seen only by AQS)" field, emailed without a reason).
  test('decline needs a reason for the applicant and an internal note, and closes the request', async ({ page }) => {
    const state: State = { status: 'in_review', orgId: null }
    const mock = await asPlatformAdmin(page, state)
    await page.goto(`/admin/requests/${REQ_ID}`)
    await page.getByRole('radio', { name: 'Decline' }).check()
    const decline = page.getByRole('form', { name: 'Decline' })
    await decline.getByRole('button', { name: 'Decline request' }).click()
    await expect(decline.getByText('Write the reason the applicant will receive.')).toBeVisible()
    await expect(decline.getByText('Record why the request is declined, for AQS.')).toBeVisible()
    expect(mock.calls.filter((c) => c.name === 'decline_organization_request')).toHaveLength(0)
    await decline.getByLabel('Reason sent to the applicant').fill('We could not confirm the organization is registered.')
    await decline.getByLabel('Internal note').fill('Could not confirm the organization.')
    await decline.getByRole('button', { name: 'Decline request' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('with the reason you wrote for them. Your internal note is not included.')
    await dialog.getByRole('button', { name: 'Decline request' }).click()
    await expect(page.getByText('The request was declined. The applicant is emailed the reason you gave them; your internal note is not included.')).toBeVisible()
    expect(mock.calls.find((c) => c.name === 'decline_organization_request')?.body).toEqual({
      p_id: REQ_ID,
      p_note: 'Could not confirm the organization.',
      p_applicant_reason: 'We could not confirm the organization is registered.',
    })
    await expect(page.getByRole('form', { name: 'Decline' })).toHaveCount(0)
    await expect(page.getByText('Could not confirm the organization.')).toBeVisible()
    await expect(page.getByText('We could not confirm the organization is registered.')).toBeVisible()
  })

  test('a slug that is taken is explained and the request stays in review', async ({ page }) => {
    const state: State = { status: 'in_review', orgId: null }
    await asPlatformAdmin(page, state, {
      rpc: { approve_organization_request: () => ({ status: 409, json: { code: '23505', message: 'duplicate key value violates unique constraint "organizations_slug_key"' } }) },
    })
    await page.goto(`/admin/requests/${REQ_ID}`)
    await page.getByRole('radio', { name: 'Approve' }).check()
    const approve = page.getByRole('form', { name: 'Approve' })
    await approve.getByLabel('What you checked').fill('Website checked.')
    await approve.getByRole('button', { name: 'Approve and activate' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Approve and activate' }).click()
    await expect(page.getByRole('alert').first()).toBeVisible()
    await expect(page).toHaveURL(`/admin/requests/${REQ_ID}`)
    await expect(page.getByRole('form', { name: 'Approve' })).toBeVisible()
  })

  test('documents open through a signed link from the function; history is listed', async ({ page }) => {
    await page.addInitScript(() => {
      ;(window as unknown as { __opened: string[] }).__opened = []
      window.open = ((url: string) => {
        ;(window as unknown as { __opened: string[] }).__opened.push(url)
        return {} as Window
      }) as typeof window.open
    })
    const mock = await asPlatformAdmin(page, { status: 'in_review', orgId: null })
    mock.functions['organisation-request'] = () => ({ json: { url: 'https://signed.example.test/doc', expiresAt: '2099-01-01T00:00:00Z' } })
    await page.goto(`/admin/requests/${REQ_ID}`)
    const docs = page.getByRole('region', { name: 'Documents' })
    await expect(docs).toContainText('registration.pdf')
    await expect(docs.getByRole('listitem').filter({ hasText: 'logo.png' })).toContainText('Not received')
    await docs.getByRole('button', { name: 'View registration.pdf' }).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual(['https://signed.example.test/doc'])
    expect(mock.calls.find((c) => c.kind === 'functions')?.body).toEqual({ action: 'document_url', id: DOCS[0].id })
    const history = page.getByRole('region', { name: 'History' })
    await expect(history.getByRole('listitem')).toHaveCount(2)
    await expect(history).toContainText('Review started')
  })

  test('request more information: emailed question, then the review is resumed', async ({ page }) => {
    const state: State = { status: 'in_review', orgId: null }
    const mock = await asPlatformAdmin(page, state)
    await page.goto(`/admin/requests/${REQ_ID}`)
    await page.getByRole('radio', { name: 'Ask for more information' }).check()
    const ask = page.getByRole('form', { name: 'Ask for more information' })
    await ask.getByRole('button', { name: 'Send the question' }).click()
    await expect(ask.getByText('Write what you need from the applicant.')).toBeVisible()
    await ask.getByLabel('What you need from the applicant').fill('Please send a registration certificate.')
    await ask.getByRole('button', { name: 'Send the question' }).click()
    await expect(page.getByText('Your question was saved and emailed to the applicant. The request now waits for their reply.')).toBeVisible()
    expect(mock.calls.find((c) => c.name === 'request_more_information')?.body).toEqual({ p_id: REQ_ID, p_message: 'Please send a registration certificate.' })
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Waiting for information')
    await expect(page.getByRole('radio', { name: 'Approve' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Resume review' }).click()
    await expect(page.getByRole('radio', { name: 'Approve' })).toBeVisible()
  })

  test('a request that is not there is "not found"; a refusal stays a refusal', async ({ page }) => {
    let answer: ReturnType<Handler> = { status: 400, json: { code: '22023', message: 'AQS: no such request' } }
    await asPlatformAdmin(page, { status: 'new', orgId: null }, { rpc: { organization_request_detail: () => answer } })
    await page.goto(`/admin/requests/${REQ_ID}`)
    await expect(page.getByRole('heading', { name: "We couldn't find that page" })).toBeVisible()
    answer = { status: 403, json: { code: '42501', message: 'AQS: not permitted' } }
    await page.reload()
    await expect(page.getByText('You do not have permission to do that.')).toBeVisible()
    await expect(page.getByRole('heading', { name: "We couldn't find that page" })).toHaveCount(0)
  })

  test('someone who is not a Platform Admin cannot open the queue or a request', async ({ page }) => {
    await signIn(page)
    const mock = await mockSupabase(page, { tables: sessionTables() })
    await page.goto('/admin/requests')
    await expect(page.getByRole('heading', { name: "You don't have access to this page" })).toBeVisible()
    await page.goto(`/admin/requests/${REQ_ID}`)
    await expect(page.getByRole('heading', { name: "You don't have access to this page" })).toBeVisible()
    expect(mock.calls.filter((c) => c.name.startsWith('organization_request'))).toEqual([])
  })

  for (const width of [1440, 390]) {
    test(`queue and request pages have no axe violations at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await asPlatformAdmin(page, { status: 'in_review', orgId: null })
      await page.goto('/admin/requests')
      await page.getByRole('tab', { name: 'In review' }).click()
      await expect(page.getByRole('link', { name: 'Open ZZ Test Training Co' })).toBeVisible()
      await page.screenshot({ path: `test-results/wp3-screens/admin-requests-${width}.png`, fullPage: true })
      await axe(page)
      await page.goto(`/admin/requests/${REQ_ID}`)
      await page.getByRole('radio', { name: 'Approve' }).check()
      await expect(page.getByRole('form', { name: 'Approve' })).toBeVisible()
      await page.screenshot({ path: `test-results/wp3-screens/admin-request-detail-${width}.png`, fullPage: true })
      await axe(page)
    })
  }
})

/* ---------------------------------------------------------------- After approval */

async function openNewOrganization(page: Page, invitations: unknown[] = []) {
  return asPlatformAdmin(page, { status: 'approved', orgId: NEW_ORG_ID }, {
    tables: {
      organizations: () => ({ json: [{ id: NEW_ORG_ID, name: 'ZZ Test Training Co', slug: 'zz-test-training-co', status: 'draft', created_at: '2026-11-10T10:00:00Z', activated_at: null, suspended_at: null }] }),
      organization_memberships: () => ({ json: [] }),
      invitations: () => ({ json: invitations }),
    },
    rpc: {
      platform_report: () => ({ json: [] }),
      organization_profile: () => ({ json: [PROFILE] }),
      set_organization_profile: () => ({ json: null }),
    },
  })
}

test.describe('the draft organization after approval', () => {
  test('people named in the request can be invited in one step; nothing is sent until Send invitation', async ({ page }) => {
    const mock = await openNewOrganization(page, [
      { id: 'i1', email: 'admin.two@zz-test.example', role: 'org_admin', status: 'pending', created_at: '2026-11-10T10:05:00Z', expires_at: '2099-01-01T00:00:00Z', accepted_at: null },
    ])
    await page.goto(`/admin/organizations/${NEW_ORG_ID}?tab=people`)
    const proposed = page.getByRole('region', { name: 'Named in the request' })
    await expect(proposed).toContainText('Request REQ-F001AB')
    await expect(proposed.getByRole('listitem').filter({ hasText: 'admin.two@zz-test.example' })).toContainText('Invitation exists')
    await proposed.getByRole('button', { name: 'Invite admin.one@zz-test.example as Organization Admin' }).click()
    const field = page.getByRole('dialog', { name: 'Invite Organization Admins' }).getByLabel('Email addresses')
    await expect(field).toHaveValue('admin.one@zz-test.example')
    await expect(field).toBeFocused()
    await page.screenshot({ path: 'test-results/wp3-screens/organization-after-approval-1440.png', fullPage: true })
    // Reading the invitation list is fine; creating one (the invitations function) is not.
    expect(mock.calls.filter((c) => c.kind === 'functions' || (c.method !== 'GET' && /invitation/.test(c.name) && c.name !== 'invitation_email_status'))).toEqual([])
  })

  test('the profile prefilled from the request is shown and can be edited', async ({ page }) => {
    const mock = await openNewOrganization(page)
    await page.goto(`/admin/organizations/${NEW_ORG_ID}?tab=details`)
    const profile = page.getByRole('form', { name: 'Profile' })
    await expect(profile.getByLabel('Type of organization')).toHaveValue('company')
    await expect(profile.getByLabel('Primary contact name')).toHaveValue('Test Contact')
    await expect(profile.getByLabel('Primary contact email')).toHaveValue('contact@zz-test.example')
    await profile.getByLabel('Country').fill('Uganda')
    await page.getByRole('button', { name: 'Save profile' }).click()
    await expect(page.getByText('The organization profile was saved.')).toBeVisible()
    expect(mock.calls.find((c) => c.name === 'set_organization_profile')?.body).toEqual({
      p_org: NEW_ORG_ID,
      p_organization_type: 'company',
      p_country: 'Uganda',
      p_website: 'https://zz-test.example',
      p_contact_name: 'Test Contact',
      p_contact_email: 'contact@zz-test.example',
    })
  })

  test("the organization's Org Admin sees the profile read-only in Org settings", async ({ page }) => {
    const ORG = { id: NEW_ORG_ID, name: 'ZZ Test Training Co', slug: 'zz-test-training-co', status: 'active' }
    await signIn(page)
    const mock = await mockSupabase(page, {
      tables: sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'org_admin' }], organizations: ORG }]),
      rpc: { organization_profile: () => ({ json: [PROFILE] }) },
    })
    await page.goto('/o/zz-test-training-co/manage/settings')
    const card = page.getByRole('region', { name: 'Organization profile' })
    await expect(card).toContainText('Kenya')
    await expect(card).toContainText('Test Contact · contact@zz-test.example')
    // 1-9 finding 6: one spelling on this page ("Organization", as in the page title)
    await expect(page.locator('#main-content').getByText(/Organisation/)).toHaveCount(0)
    await expect(card.getByRole('button')).toHaveCount(0)
    await expect(card.getByRole('textbox')).toHaveCount(0)
    expect(mock.calls.find((c) => c.name === 'organization_profile')?.body).toEqual({ p_org: ORG.id })
    await axe(page)
  })
})
