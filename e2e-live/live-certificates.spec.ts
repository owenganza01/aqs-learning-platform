import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn, type Mock } from './mock-supabase.js'
import { settleAnimations } from '../e2e/settle-animations.js'

// A11 (0026, 23 November 2026): certificates. Learners list and download their own certificates (and
// open the emailed /certificates/<id> link); the completion page offers the download; Organization
// Admins upload a template, place the fields, preview and activate it, and see certificates issued; anyone
// checks a certificate ID. Against the MOCKED Supabase API. Who may do what is enforced and tested in the
// database (pgTAP 099); these tests check the screens. Synthetic data only.

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ZZ Training Co', slug: 'abc', status: 'active' }
const CERT_ID = '00000000-0000-4000-8000-00000000ce01'
const CERT = { id: CERT_ID, code: 'K7QM-3XPA-9RTD-W2HF', course_id: COURSE.id, course_title: COURSE.title, organization_name: ORG.name, completed_at: '2026-11-20T10:00:00Z', status: 'emailed', generated_at: '2026-11-20T10:05:00Z' }
const PENDING = { ...CERT, id: '00000000-0000-4000-8000-00000000ce02', code: 'AAAA-BBBB-CCCC-DDDD', course_id: 'other', course_title: 'ZZ Second Course', status: 'pending' }
const PLACE = { x: 0.5, y: 0.45, size: 32, align: 'center', color: '#111827', max_width: 0.8, font: 'serif-bold' }
const PLACEMENTS = { participant_name: PLACE, course_title: { ...PLACE, y: 0.56, size: 18 }, organization_name: { ...PLACE, y: 0.63, size: 14 }, completion_date: { ...PLACE, x: 0.3, y: 0.8, size: 12 }, certificate_id: { ...PLACE, x: 0.7, y: 0.8, size: 10 } }
const TEMPLATE = { id: '00000000-0000-4000-8000-00000000ce10', name: 'ZZ Classic', kind: 'pdf', page_width: 842, page_height: 595, placements: PLACEMENTS, date_locale: 'en-GB', is_active: false, file_size_bytes: 2048, created_at: '2026-11-21T00:00:00Z', updated_at: '2026-11-21T00:00:00Z', issued: 0 }
const ISSUED = [{ id: CERT_ID, code: CERT.code, participant_name: 'ZZ Lea One', course_id: COURSE.id, course_title: COURSE.title, completed_at: CERT.completed_at, status: 'emailed', attempts: 1, generated_at: CERT.generated_at, emailed_at: CERT.generated_at }]
const FILE_URL = 'https://files.example.test/certificate.pdf'

async function routeFile(page: Page) {
  await page.route(FILE_URL, (route) =>
    route.fulfill({ status: 200, headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="certificate-K7QM-3XPA-9RTD-W2HF.pdf"' }, body: '%PDF-1.7\n%%EOF' }),
  )
}

async function asLearner(page: Page, certificates: unknown = [CERT, PENDING]): Promise<Mock> {
  await signIn(page)
  await routeFile(page)
  return mockSupabase(page, {
    tables: { ...sessionTables(), courses: () => ({ json: [{ ...COURSE }] }), enrollments: () => ({ json: [] }), lesson_progress: () => ({ json: [] }), course_instructor_names: () => ({ json: [] }) },
    rpc: {
      my_certificates: () => (certificates === 'missing' ? { status: 404, json: { code: 'PGRST202', message: 'not found' } } : { json: certificates }),
      my_enrolled_course_titles: () => ({ json: [] }),
      claim_domain_membership: () => ({ json: { status: 'not_eligible' } }),
    },
    functions: { 'certificate-url': () => ({ json: { url: FILE_URL, expiresAt: '2026-11-23T10:15:00Z' } }) },
  })
}

async function asOrgAdmin(page: Page): Promise<Mock> {
  await signIn(page)
  await routeFile(page)
  const state = { templates: [TEMPLATE] as Array<typeof TEMPLATE> }
  return mockSupabase(page, {
    tables: {
      ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'org_admin' }], organizations: ORG }]),
      courses: () => ({ json: [] }),
      enrollments: () => ({ json: [] }),
      invitations: () => ({ json: [] }),
    },
    rpc: {
      certificate_templates: () => ({ json: state.templates }),
      org_certificates: () => ({ json: ISSUED }),
      create_certificate_template: () => {
        state.templates = [...state.templates, { ...TEMPLATE, id: '00000000-0000-4000-8000-00000000ce11', name: 'ZZ New design', kind: 'png' }]
        return { json: '00000000-0000-4000-8000-00000000ce11' }
      },
      update_certificate_template: () => ({ json: null }),
      activate_certificate_template: () => {
        state.templates = state.templates.map((t) => ({ ...t, is_active: t.id === TEMPLATE.id }))
        return { json: null }
      },
      deactivate_certificate_template: () => ({ json: null }),
      claim_domain_membership: () => ({ json: { status: 'not_eligible' } }),
    },
    storage: { 'certificate-templates': () => ({ json: { Key: 'ok' } }) },
    functions: {
      'certificate-url': ({ body }) =>
        (body as { kind: string }).kind === 'preview'
          ? { json: { pdf: Buffer.from('%PDF-1.7\n%%EOF').toString('base64'), width: 842, height: 595 } }
          : { json: { url: FILE_URL, expiresAt: '2026-11-23T10:15:00Z' } },
    },
  })
}

/** A white 17 × 22 picture: the shape of US Letter, upright. */
const PORTRAIT_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABEAAAAWCAIAAACpCuAVAAAAGElEQVR4nGP4TzpgGNUzqmdUz6geCvQAAMPPXdvbC9vjAAAAAElFTkSuQmCC', 'base64')

test('learner: the Certificates page lists own certificates; issued ones download through certificate-url', async ({ page }) => {
  const mock = await asLearner(page)
  await page.goto('/certificates')
  await expect(page.getByRole('heading', { level: 1, name: 'Certificates' })).toBeVisible()
  const list = page.getByRole('list', { name: 'Your certificates' })
  await expect(list.getByRole('heading', { name: COURSE.title })).toBeVisible()
  await expect(list.getByText('K7QM-3XPA-9RTD-W2HF')).toBeVisible()
  await expect(list.getByText('Being prepared')).toBeVisible()
  await expect(list.getByRole('button', { name: /Download certificate for ZZ Second Course/ })).toHaveCount(0)
  const download = page.waitForEvent('download')
  await list.getByRole('button', { name: `Download certificate for ${COURSE.title}` }).click()
  expect((await download).suggestedFilename()).toBe('certificate-K7QM-3XPA-9RTD-W2HF.pdf')
  expect(mock.calls.find((c) => c.name === 'certificate-url')?.body).toEqual({ kind: 'certificate', id: CERT_ID })
  await expect(page.getByRole('navigation', { name: /workspace|main|primary/i }).first().getByRole('link', { name: 'Certificates' })).toHaveAttribute('aria-current', 'page')
})

test('learner: the emailed link /certificates/<id> shows that certificate; an unknown id says so', async ({ page }) => {
  await asLearner(page)
  await page.goto(`/certificates/${CERT_ID}`)
  await expect(page.getByRole('heading', { name: COURSE.title })).toBeVisible()
  await expect(page.getByText('ZZ Second Course')).toHaveCount(0)
  await page.goto('/certificates/00000000-0000-4000-8000-00000000ffff')
  await expect(page.getByRole('heading', { name: 'We could not find that certificate' })).toBeVisible()
})

test('learner: one certificate shows its summary, how to check it, and downloads (redesign phase 2)', async ({ page }) => {
  const mock = await asLearner(page)
  await page.goto(`/certificates/${CERT_ID}`)
  await expect(page.getByRole('heading', { level: 1, name: COURSE.title })).toBeVisible()
  const summary = page.getByRole('region', { name: 'Certificate summary' })
  await expect(summary).toContainText('Ada Learner')
  await expect(summary).toContainText(CERT.code)
  await expect(page.getByRole('heading', { name: 'Let someone check it' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Check a certificate' })).toHaveAttribute('href', '/verify-certificate')
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText(`Certificates/${COURSE.title}`)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: `Download certificate for ${COURSE.title}` }).click()
  expect((await download).suggestedFilename()).toBe('certificate-K7QM-3XPA-9RTD-W2HF.pdf')
  expect(mock.calls.find((c) => c.name === 'certificate-url')?.body).toEqual({ kind: 'certificate', id: CERT_ID })
  // Phase 3 (staging review): the ruler uses whole-pixel ticks so it looks even at every zoom.
  await expect(summary.locator('span[aria-hidden="true"]').last()).toHaveCSS('width', '142px')
  await settleAnimations(page)
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
})

test('learner: before migration 0026 the page says certificates are not available yet', async ({ page }) => {
  await asLearner(page, 'missing')
  await page.goto('/certificates')
  await expect(page.getByText('Certificates are not available yet.')).toBeVisible()
})

test('completion page: Download certificate when the course issued one', async ({ page }) => {
  await signIn(page)
  await routeFile(page)
  const mock = await mockSupabase(page, {
    tables: {
      ...sessionTables(),
      courses: () => ({ json: [{ ...COURSE }] }),
      course_instructor_names: () => ({ json: [] }),
      enrollments: () => ({ json: [{ id: 'e1', course_id: COURSE.id, status: 'completed', source: 'self', enrolled_at: '2026-11-01T00:00:00Z', due_at: null, completed_at: '2026-11-20T10:00:00Z' }] }),
    },
    rpc: { my_certificates: () => ({ json: [CERT] }), claim_domain_membership: () => ({ json: { status: 'not_eligible' } }) },
    functions: { 'certificate-url': () => ({ json: { url: FILE_URL, expiresAt: '2026-11-23T10:15:00Z' } }) },
  })
  await page.goto(`/learn/courses/${COURSE.id}/complete`)
  await expect(page.getByText('Congratulations!')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download certificate' }).click()
  await download
  expect(mock.calls.find((c) => c.name === 'certificate-url')?.body).toEqual({ kind: 'certificate', id: CERT_ID })
})

/* Issue 73: the drawn certificate showed today's profile name; the file keeps the name it was issued with. */
test('learner: the drawn certificate keeps the name it was issued with, here and on the completion page', async ({ page }) => {
  await signIn(page)
  await mockSupabase(page, {
    tables: {
      ...sessionTables(),
      courses: () => ({ json: [{ ...COURSE }] }),
      course_instructor_names: () => ({ json: [] }),
      enrollments: () => ({ json: [{ id: 'e1', course_id: COURSE.id, status: 'completed', source: 'self', enrolled_at: '2026-11-01T00:00:00Z', due_at: null, completed_at: '2026-11-20T10:00:00Z' }] }),
    },
    rpc: { my_certificates: () => ({ json: [{ ...CERT, participant_name: 'Ada Before' }] }), claim_domain_membership: () => ({ json: { status: 'not_eligible' } }) },
  })
  await page.goto(`/certificates/${CERT_ID}`)
  const summary = page.getByRole('region', { name: 'Certificate summary' })
  await expect(summary).toContainText('Ada Before')
  await expect(summary).not.toContainText('Ada Learner')
  await page.goto('/certificates')
  await expect(page.getByRole('list', { name: 'Your certificates' })).toContainText('Ada Before')
  await page.goto(`/learn/courses/${COURSE.id}/complete`)
  const own = page.getByRole('region', { name: 'Your certificate' })
  await expect(own).toContainText('Ada Before')
  await expect(own).not.toContainText('Ada Learner')
})

test('learner: the profile says that certificates keep their name', async ({ page }) => {
  await asLearner(page)
  await page.goto('/profile')
  await expect(page.getByLabel('Display name')).toHaveAccessibleDescription('Certificates you already have keep the name printed on them.')
})

test('org admin: a design is placed (keyboard and exact numbers), tried, saved and put to use', async ({ page }) => {
  const mock = await asOrgAdmin(page)
  await page.goto(`/o/${ORG.slug}/manage/certificates`)
  await expect(page.getByRole('heading', { level: 1, name: 'Certificates' })).toBeVisible()
  // Issued certificates of members come first.
  await expect(page.getByRole('table', { name: 'Certificates issued' }).getByText('ZZ Lea One')).toBeVisible()
  await expect(page.getByText('No design is in use, so learners who finish a course now get no certificate.')).toBeVisible()
  await page.getByRole('button', { name: 'Choose a design' }).click()

  await page.getByRole('list', { name: 'Certificate designs' }).getByRole('link', { name: 'Edit ZZ Classic' }).click()
  await expect(page).toHaveURL(new RegExp(`/manage/certificates/${TEMPLATE.id}$`))
  const box = page.getByRole('button', { name: /^Participant name: 50% across, 45% down/ })
  await expect(box).toBeVisible()
  await box.focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+ArrowDown')
  await expect(page.getByRole('button', { name: /^Participant name: 50.5% across, 50% down/ })).toBeVisible()
  await page.getByRole('spinbutton', { name: 'Text size (pt)' }).fill('28')
  await page.getByText('Exact position and width').click()
  await expect(page.getByRole('spinbutton', { name: 'Across (%)' })).toHaveValue('50.5')
  await page.getByRole('button', { name: 'Add a signatory line' }).click()
  await page.getByRole('textbox', { name: 'Signatory line' }).fill('ZZ Sam Example, Head of Training')
  await page.getByRole('tab', { name: 'Finished example' }).click()
  await expect(page.locator('iframe[title="Finished certificate with sample details"]')).toBeVisible()
  const previewCall = mock.calls.filter((c) => c.name === 'certificate-url' && (c.body as { kind: string }).kind === 'preview').at(-1)?.body as { placements: { participant_name: { x: number; size: number }; signatory: { text: string } } }
  expect(previewCall.placements.participant_name).toMatchObject({ x: 0.505, size: 28 })
  expect(previewCall.placements.signatory.text).toBe('ZZ Sam Example, Head of Training')
  await page.getByRole('button', { name: 'Save design' }).click()
  await expect(page.getByText('Design saved.')).toBeVisible()
  const saved = mock.calls.find((c) => c.name === 'update_certificate_template')?.body as { p_template: string; p_placements: { participant_name: { y: number } } }
  expect(saved.p_template).toBe(TEMPLATE.id)
  expect(saved.p_placements.participant_name.y).toBe(0.5)

  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Certificates' }).click()
  const designs = page.getByRole('list', { name: 'Certificate designs' })
  await designs.getByRole('button', { name: 'Use this design ZZ Classic' }).click()
  await expect(designs.getByText('In use', { exact: true })).toBeVisible()
  await expect(page.getByText('No design is in use', { exact: false })).toHaveCount(0)
  expect(mock.calls.find((c) => c.name === 'activate_certificate_template')?.body).toEqual({ p_template: TEMPLATE.id })
  // Taking it out of use says what follows and asks first.
  await designs.getByRole('button', { name: 'Stop using it ZZ Classic' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  expect(mock.calls.filter((c) => c.name === 'deactivate_certificate_template')).toEqual([])
})

/* Issue 46: the limit was applied on every key, so 24 became 64. `fill` enters a number in one go and hides that. */
test('org admin: numbers of a design can be typed key by key; a limit applies when the field is left', async ({ page }) => {
  const mock = await asOrgAdmin(page)
  await page.goto(`/o/${ORG.slug}/manage/certificates/${TEMPLATE.id}`)
  const number = (name: string) => page.getByRole('spinbutton', { name })
  const type = async (name: string, text: string) => {
    await number(name).press('ControlOrMeta+a')
    await number(name).pressSequentially(text)
  }
  const size = number('Text size (pt)')
  await type('Text size (pt)', '24')
  await expect(size).toHaveValue('24')
  await page.getByText('Exact position and width').click()
  await type('Maximum width (%)', '40')
  await expect(number('Maximum width (%)')).toHaveValue('40')
  await type('Across (%)', '33.5')
  await expect(page.getByRole('button', { name: /^Participant name: 33.5% across/ })).toBeVisible()

  // Emptied: the last number stays until a new one is there, and comes back if none is.
  await size.press('ControlOrMeta+a')
  await size.press('Delete')
  await expect(size).toHaveValue('')
  await size.press('Tab')
  await expect(size).toHaveValue('24')
  await size.press('ControlOrMeta+a')
  await size.press('Delete')
  await size.pressSequentially('30')
  await expect(size).toHaveValue('30')

  await type('Text size (pt)', '150')
  await expect(size).toHaveValue('150')
  await size.press('Tab')
  await expect(size).toHaveValue('96')
  // Each detail has its own numbers.
  await page.getByRole('button', { name: 'Course title', exact: true }).click()
  await expect(size).toHaveValue('18')
  await page.getByRole('button', { name: 'Participant name', exact: true }).click()
  await expect(size).toHaveValue('96')

  // What is saved is what the field then shows, with the button and with the keyboard.
  const saved = () => (mock.calls.filter((c) => c.name === 'update_certificate_template').at(-1)?.body as { p_placements: { participant_name: unknown } } | undefined)?.p_placements.participant_name
  await type('Text size (pt)', '4')
  await page.getByRole('button', { name: 'Save design' }).click()
  await expect(page.getByText('Design saved.')).toBeVisible()
  await expect(size).toHaveValue('6')
  expect(saved()).toMatchObject({ size: 6, x: 0.335, max_width: 0.4 })
  await type('Text size (pt)', '120')
  await size.press('ControlOrMeta+s')
  await expect(size).toHaveValue('96')
  await expect.poll(saved).toMatchObject({ size: 96 })
})

// Audit of 30 December 2026: migration 0052 counts the certificates of current members only, so the page says that.
test('org admin: a design says how many certificates current members have with it', async ({ page }) => {
  const mock = await asOrgAdmin(page)
  mock.rpc.certificate_templates = () => ({ json: [{ ...TEMPLATE, is_active: true, issued: 12 }, { ...TEMPLATE, id: '00000000-0000-4000-8000-00000000ce12', name: 'ZZ Unused' }] })
  await page.goto(`/o/${ORG.slug}/manage/certificates?tab=designs`)
  const designs = page.getByRole('list', { name: 'Certificate designs' }).locator(':scope > li')
  await expect(designs.filter({ hasText: 'ZZ Classic' })).toContainText('12 issued to current members.')
  await expect(designs.filter({ hasText: 'ZZ Unused' })).toContainText('None issued to current members.')
  await expect(page.getByText(/issued with it/)).toHaveCount(0)
})

test('org admin: issued certificates are found by learner, ID or course', async ({ page }) => {
  await asOrgAdmin(page)
  await page.goto(`/o/${ORG.slug}/manage/certificates?tab=issued`)
  const table = page.getByRole('table', { name: 'Certificates issued' })
  const search = page.getByLabel('Search by learner or certificate ID')
  await search.fill('lea one')
  await expect(table.getByText('ZZ Lea One')).toBeVisible()
  await search.fill('nobody like this')
  await expect(page.getByText('No certificates match')).toBeVisible()
})

test('org admin: adding a design stores the file in the organization folder, records it, and opens it for placing', async ({ page }) => {
  const mock = await asOrgAdmin(page)
  await page.goto(`/o/${ORG.slug}/manage/certificates`)
  await page.getByRole('button', { name: 'Add a design' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add a certificate design' })
  await expect(dialog.getByRole('button', { name: 'Add design' })).toBeDisabled()
  await dialog.getByLabel('Design file').setInputFiles({ name: 'design.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') })
  await expect(dialog.getByText('Choose a PDF, PNG or JPEG file.')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Add design' })).toBeDisabled()
  await dialog.getByLabel('Name').fill('ZZ New design')
  await dialog.getByLabel('Design file').setInputFiles({ name: 'design.png', mimeType: 'image/png', buffer: PORTRAIT_PNG })
  // The page size follows the picture's own shape.
  await expect(dialog.getByLabel('Page size')).toHaveValue('letter-portrait')
  await dialog.getByRole('button', { name: 'Add design' }).click()
  await expect.poll(() => mock.calls.filter((c) => c.name === 'create_certificate_template').length).toBe(1)
  const stored = mock.calls.find((c) => c.kind === 'storage' && c.name === 'certificate-templates')
  expect(stored?.url).toMatch(new RegExp(`/certificate-templates/${ORG.id}/[0-9a-f-]{36}\\.png$`))
  const created = mock.calls.find((c) => c.name === 'create_certificate_template')?.body as Record<string, unknown>
  expect(created).toMatchObject({ p_org: ORG.id, p_name: 'ZZ New design', p_kind: 'png', p_page_width: 612, p_page_height: 792 })
  expect(String(created.p_file_path)).toBe(new URL(stored!.url).pathname.split('/certificate-templates/')[1])
  await expect(page).toHaveURL(/\/manage\/certificates\/[^/]+$/)
  await expect(page.getByText(/Your design is added\./)).toBeVisible()
})

test('org admin: leaving a design with changes that are not saved asks first', async ({ page }) => {
  await asOrgAdmin(page)
  await page.goto(`/o/${ORG.slug}/manage/certificates/${TEMPLATE.id}`)
  const name = page.getByLabel('Name of this design')
  await name.fill('ZZ Renamed')
  const back = page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Certificates' })
  await back.click()
  const question = page.getByRole('dialog', { name: 'Leave without saving?' })
  await question.getByRole('button', { name: 'Keep editing' }).click()
  await expect(name).toHaveValue('ZZ Renamed')
  await back.click()
  await question.getByRole('button', { name: 'Leave without saving' }).click()
  await expect(page).toHaveURL(/\/manage\/certificates\?tab=designs$/)
})

test('public: a certificate ID can be checked; the answer is minimal', async ({ page }) => {
  const mock = await mockSupabase(page, {
    functions: {
      'certificate-verify': ({ body }) =>
        (body as { code: string }).code === 'K7QM-3XPA-9RTD-W2HF'
          ? { json: { valid: true, participantName: 'ZZ Lea One', courseTitle: COURSE.title, organizationName: ORG.name, completedOn: '2026-11-20' } }
          : { json: { valid: false } },
    },
  })
  await page.goto('/verify-certificate')
  await page.getByRole('textbox', { name: 'Certificate ID' }).fill('K7QM-3XPA-9RTD-W2HF')
  await page.getByRole('button', { name: 'Check certificate' }).click()
  await expect(page.getByRole('heading', { name: 'This certificate is valid' })).toBeVisible()
  await expect(page.getByText('ZZ Lea One')).toBeVisible()
  await page.getByRole('textbox', { name: 'Certificate ID' }).fill('AAAA-BBBB-CCCC-DDDD')
  await page.getByRole('button', { name: 'Check certificate' }).click()
  await expect(page.getByRole('heading', { name: 'We could not find a valid certificate with this ID' })).toBeVisible()
  await expect(page.getByText('ZZ Lea One')).toHaveCount(0)
  expect(mock.calls.filter((c) => c.name === 'certificate-verify')).toHaveLength(2)
})

test('public: 0038 (OD-12) a deactivated holder\'s certificate is still valid, with the name withheld', async ({ page }) => {
  await mockSupabase(page, {
    functions: {
      'certificate-verify': () => ({ json: { valid: true, participantName: null, courseTitle: COURSE.title, organizationName: ORG.name, completedOn: '2026-11-20' } }),
    },
  })
  await page.goto('/verify-certificate')
  await page.getByRole('textbox', { name: 'Certificate ID' }).fill('K7QM-3XPA-9RTD-W2HF')
  await page.getByRole('button', { name: 'Check certificate' }).click()
  await expect(page.getByRole('heading', { name: 'This certificate is valid' })).toBeVisible()
  await expect(page.getByText('Name withheld (this account has been closed)')).toBeVisible()
  await expect(page.getByText(COURSE.title)).toBeVisible()
})

for (const [name, open] of [
  ['learner certificates', async (page: Page) => { await asLearner(page); await page.goto('/certificates'); await expect(page.getByRole('list', { name: 'Your certificates' })).toBeVisible() }],
  ['org admin certificate designs', async (page: Page) => { await asOrgAdmin(page); await page.goto(`/o/${ORG.slug}/manage/certificates?tab=designs`); await expect(page.getByRole('link', { name: 'Edit ZZ Classic' })).toBeVisible() }],
  ['org admin adding a design', async (page: Page) => { await asOrgAdmin(page); await page.goto(`/o/${ORG.slug}/manage/certificates`); await page.getByRole('button', { name: 'Add a design' }).click(); await expect(page.getByRole('dialog')).toBeVisible() }],
  ['org admin certificate designer', async (page: Page) => { await asOrgAdmin(page); await page.goto(`/o/${ORG.slug}/manage/certificates/${TEMPLATE.id}`); await expect(page.getByRole('group', { name: /Certificate page/ })).toBeVisible() }],
  ['public certificate check', async (page: Page) => { await mockSupabase(page, {}); await page.goto('/verify-certificate'); await expect(page.getByRole('heading', { name: 'Check a certificate' })).toBeVisible() }],
] as const) {
  test(`accessibility: ${name} has no WCAG 2.2 AA violations`, async ({ page }) => {
    await open(page)
    await settleAnimations(page)
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
  })
}

// PR #67 audit (7 December 2026): the template form stayed wider than a phone screen.
for (const path of ['', '?tab=designs', `/${TEMPLATE.id}`]) {
  test(`org admin certificates${path && path.startsWith('?') ? ' (designs)' : path ? ' (one design)' : ''}: no horizontal scrolling at 390 px`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await asOrgAdmin(page)
    await page.goto(`/o/${ORG.slug}/manage/certificates${path}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  })
}

/* The owner's own try, 30 December 2026: nothing said how long a certificate takes. The job runs every 15 minutes. */
for (const [minutes, expected, other] of [
  [2, "It's usually ready within 15 minutes.", "It's taking longer than usual."],
  [45, "It's taking longer than usual.", "It's usually ready within 15 minutes."],
] as const) {
  test(`a certificate still being prepared after ${minutes} minutes says how long to expect, on every page`, async ({ page }) => {
    const waiting = { ...PENDING, course_id: COURSE.id, completed_at: new Date(Date.now() - minutes * 60_000).toISOString() }
    await signIn(page)
    await mockSupabase(page, {
      tables: {
        ...sessionTables(),
        courses: () => ({ json: [COURSE] }),
        enrollments: () => ({ json: [{ id: 'e', course_id: COURSE.id, status: 'completed', source: 'self', enrolled_at: '2026-12-01T00:00:00Z', due_at: null, completed_at: waiting.completed_at }] }),
        course_instructor_names: () => ({ json: [] }),
        quizzes: () => ({ json: [] }),
      },
      rpc: { my_certificates: () => ({ json: [waiting] }) },
    })
    for (const path of [`/learn/courses/${COURSE.id}/complete`, '/certificates', `/certificates/${waiting.id}`]) {
      await page.goto(path)
      await expect(page.getByRole('main').getByText(expected), path).toBeVisible()
      await expect(page.getByText(other), path).toHaveCount(0)
      await expect(page.getByRole('main').getByText(/We'll email/), path).toBeVisible()
    }
  })
}
