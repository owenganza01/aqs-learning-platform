import { expect, test, type Page, type Route } from '@playwright/test'
import { mockSupabase, sessionTables, signIn, USER, type Handler } from './mock-supabase.js'

// Migration 0032 against the MOCKED Supabase API and a mocked R2 address: the browser side of the R2
// upload (signed part links from r2-upload, parts PUT straight to R2, complete, finish), the YouTube
// transfer status the course team sees, the reviewer's R2 preview and retry, and the Platform Admin
// page that connects the AQS channel and runs the storage check. Synthetic data only. The database
// decides every step (pgTAP 320, 321); these tests show the screens send exactly what it checks.

const ORG = { id: '00000000-0000-4000-8000-0000000000b1', name: 'ABC Corporation', slug: 'abc', status: 'active' }
const COURSE_ID = '00000000-0000-4000-8000-0000000000d1'
const LESSON = '00000000-0000-4000-8000-0000000000e1'
const SUB = '00000000-0000-4000-8000-0000000000f1'
const OTHER = '00000000-0000-4000-8000-0000000000a9'
const R2 = 'https://e24d46b66a05c07a11810bb5b58274a8.r2.cloudflarestorage.com'
const video = { name: 'lecture.mp4', mimeType: 'video/mp4', buffer: Buffer.from('fake mp4 bytes for the R2 test') }

function course() {
  return {
    id: COURSE_ID, org_id: ORG.id, owner_type: 'organization', title: 'ZZ Safety basics', slug: 'zz-safety-basics', summary: '',
    thumbnail_path: null, status: 'draft', visibility: 'public', enrollment_policy: 'assigned', publication_requested_at: null,
    course_staff: [{ user_id: USER.id }],
    course_modules: [{ id: 'm1', title: 'Week one', position: 0, lessons: [
      { id: LESSON, title: 'Lecture one', type: 'video', position: 0, is_preview: false, preview_requested_at: null,
        lesson_contents: [{ body: '', video_path: null, youtube_id: null }], lesson_resources: [], quizzes: [] },
    ] }],
  }
}

function sub(status: string) {
  return {
    id: SUB, lesson_id: LESSON, version: 1, status, file_name: 'lecture.mp4', content_type: 'video/mp4', size_bytes: video.buffer.length,
    spoken_language: 'en', caption_source: 'youtube_automatic', object_path: `${COURSE_ID}/${LESSON}/submission-0000-lecture.mp4`, caption_path: null,
    submitted_at: '2026-12-13T08:00:00Z', content_decided_at: null, content_decision_reason: null, youtube_id: null, is_master: false, created_at: '2026-12-13T07:59:00Z',
  }
}

function transfer(state: string, extra: Record<string, unknown> = {}) {
  return { submission_id: SUB, lesson_id: LESSON, version: 1, state, percent: 0, last_error: null, youtube_id: null, storage_backend: 'r2', ...extra }
}

async function openEditor(page: Page, rpc: Record<string, Handler>, functions: Record<string, Handler> = {}) {
  await signIn(page)
  const mock = await mockSupabase(page, {
    tables: {
      ...sessionTables([{ id: 'mem1', org_id: ORG.id, status: 'active', membership_roles: [{ role: 'instructor' }], organizations: ORG }]),
      courses: () => ({ json: [course()] }),
      enrollments: () => ({ json: [] }),
    },
    rpc: {
      course_people: () => ({ json: [{ course_id: COURSE_ID, created_by: USER.id, publication_requested_by: null, published_by: null, archived_by: null }] }),
      ...rpc,
    },
    functions,
  })
  await page.goto(`/o/abc/teach/courses/${COURSE_ID}`)
  await expect(page.getByRole('heading', { level: 1, name: /ZZ Safety basics/ })).toBeVisible()
  return mock
}

test('R2 upload: an interrupted R2 submission resumes; parts go straight to R2 with signed links, then complete and finish', async ({ page }) => {
  const rows = [sub('uploading')]
  const puts: Array<{ url: string; size: number }> = []
  await page.route(`${R2}/**`, async (route: Route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'PUT', 'Access-Control-Allow-Headers': '*' } })
    puts.push({ url: req.url(), size: req.postDataBuffer()?.length ?? 0 })
    return route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag', ETag: '"etag-part-1"' }, body: '' })
  })
  let finished = false
  const mock = await openEditor(page, {
    my_video_submissions: () => ({ json: rows }),
    video_upload_status: () => ({ json: [transfer('uploading')] }),
    finish_video_submission: () => {
      finished = true
      rows.splice(0, 1, sub('submitted'))
      return { json: null }
    },
  }, {
    'r2-upload': ({ body }) => {
      const b = body as Record<string, unknown>
      if (b.action === 'start') return { json: { upload_id: 'up-1', part_size: 10 * 1024 * 1024, part_count: 1, parts: [{ n: 1, url: `${R2}/aqs-staging-video-uploads/videos/x/${SUB}/v1?partNumber=1&uploadId=up-1&X-Amz-Signature=zz` }] } }
      if (b.action === 'complete') return { json: { ok: true } }
      return { status: 400, json: { error: { kind: 'invalid', message: 'unexpected' } } }
    },
  })
  const form = page.getByRole('form', { name: 'Resume the video upload' })
  await form.locator('input[type=file]').first().setInputFiles(video)
  await expect(form.getByLabel('Spoken language', { exact: true })).toHaveValue('en') // kept from the open submission
  for (const box of await form.getByRole('checkbox').all()) await box.check()
  await form.getByRole('button', { name: 'Resume upload' }).click()
  await expect(page.getByText('Video submitted for AQS review.')).toBeVisible()

  expect(puts).toHaveLength(1)
  expect(puts[0].url).toContain('partNumber=1')
  expect(puts[0].size).toBe(video.buffer.length)
  const r2Calls = mock.calls.filter((c) => c.name === 'r2-upload').map((c) => c.body as Record<string, unknown>)
  expect(r2Calls.map((b) => b.action)).toEqual(['start', 'complete'])
  for (const b of r2Calls) {
    expect(b.submission_id).toBe(SUB)
    expect(Object.keys(b)).not.toContain('key') // the object key always comes from the database
  }
  expect(r2Calls[1].parts).toEqual([{ n: 1, etag: '"etag-part-1"' }])
  expect(mock.calls.some((c) => c.name === 'begin_video_submission' || c.name === 'begin_r2_video_submission')).toBe(false)
  expect(finished).toBe(true)
})

test('a chosen video that is not submitted asks before leaving', async ({ page }) => {
  await openEditor(page, { my_video_submissions: () => ({ json: [] }), my_video_transfers: () => ({ json: [] }) })
  const form = page.getByRole('form', { name: 'Submit a video for review' })
  await form.locator('input[type=file]').first().setInputFiles(video)
  await page.getByRole('tab', { name: 'Course page' }).click()
  await page.getByRole('dialog', { name: 'Leave without saving?' }).getByRole('button', { name: 'Keep editing' }).click()
  await expect(form.getByText(/^Selected: /)).toBeVisible()
})

test('course team: an approved R2 submission shows where it is on its way to YouTube', async ({ page }) => {
  for (const [state, extra, text] of [
    ['upload_uploading', { percent: 42 }, 'Sending to the AQS YouTube channel: 42%.'],
    ['upload_failed', { last_error: 'YouTube upload limit reached' }, /The transfer to YouTube stopped: YouTube upload limit reached/],
  ] as const) {
    await openEditor(page, {
      my_video_submissions: () => ({ json: [sub('approved_for_publication')] }),
      video_upload_status: () => ({ json: [transfer(state, extra)] }),
    })
    await expect(page.getByRole('group', { name: 'Video submission status' }).getByText(text)).toBeVisible()
  }
})

// ---- Platform Admin ---------------------------------------------------------------------------------

async function asPlatformAdmin(page: Page, rpc: Record<string, Handler>, functions: Record<string, Handler> = {}) {
  await signIn(page)
  return mockSupabase(page, { tables: { ...sessionTables([]), platform_admins: () => ({ json: [{ user_id: USER.id }] }) }, rpc, functions })
}

function detail(status: string) {
  return {
    submission: { ...sub(status), submitted_by: OTHER, content_reviewer_id: null, non_sensitive_attested: true, technical_check: null,
      requirements_confirmed: { schema: 'aqs.video_requirements.v1', rights_cleared: true, note: 'ZZ' } },
    publication_confirmations: null,
    course: { id: COURSE_ID, title: 'ZZ Safety basics', owner_type: 'organization', status: 'draft', visibility: 'public' },
    lesson: { id: LESSON, title: 'Lecture one' },
    lookup_mode: 'blocking',
    history: [{ id: SUB, version: 1, status, submitted_at: '2026-12-13T08:00:00Z', content_decided_at: null, content_decision_reason: null, youtube_id: null, is_master: false }],
    reattachments: [],
  }
}

test('review: an R2 submission is previewed through r2-upload, not the Storage link', async ({ page }) => {
  const mock = await asPlatformAdmin(page, {
    video_submission_detail: () => ({ json: detail('submitted') }),
    video_upload_status: () => ({ json: [transfer('submitted')] }),
  }, {
    'r2-upload': () => ({ json: { url: `${R2}/aqs-staging-video-uploads/videos/x/${SUB}/v1?X-Amz-Signature=zz`, expires_in: 900 } }),
  })
  await page.route(`${R2}/**`, (route) => route.fulfill({ status: 200, contentType: 'video/mp4', body: '' }))
  await page.goto(`/admin/video-reviews/${SUB}`)
  await page.getByRole('button', { name: 'Open the preview' }).click()
  await expect.poll(() => mock.calls.filter((c) => c.name === 'r2-upload').length).toBe(1)
  expect(mock.calls.find((c) => c.name === 'r2-upload')?.body).toEqual({ action: 'preview', submission_id: SUB })
  expect(mock.calls.some((c) => c.name === 'media-url')).toBe(false)
})

test('gate 2 for R2: a failed transfer can be retried; a finished one offers its video id for the check', async ({ page }) => {
  let state = transfer('upload_failed', { last_error: 'The video is private, not unlisted' })
  const mock = await asPlatformAdmin(page, {
    video_submission_detail: () => ({ json: detail('approved_for_publication') }),
    video_upload_status: () => ({ json: [state] }),
    retry_youtube_upload: () => {
      state = transfer('upload_ready', { youtube_id: 'AbCdEfGhI_1', percent: 100 })
      return { json: null }
    },
  })
  await page.goto(`/admin/video-reviews/${SUB}`)
  const gate = page.getByRole('region', { name: 'Steps 2 and 3: YouTube' })
  await expect(gate.getByText(/The transfer to YouTube stopped: The video is private, not unlisted/)).toBeVisible()
  // Staging finding D-2 (15 Dec 2026): AQS sends an R2 video by itself, so no steps for uploading by hand.
  await expect(gate.getByText('Put it on YouTube')).toHaveCount(0)
  await expect(gate.getByRole('button', { name: 'Get the download link' })).toHaveCount(0)
  await gate.getByRole('button', { name: 'Try the YouTube transfer again' }).click()
  expect(mock.calls.find((c) => c.name === 'retry_youtube_upload')?.body).toEqual({ p_submission: SUB })
  await expect(gate.getByText(/^On the AQS channel as Unlisted, and processed\./)).toBeVisible()
  // The transfer knows the video, so nobody has to paste its link.
  await expect(gate.getByLabel('YouTube link')).toHaveValue('AbCdEfGhI_1')
  await expect(gate.getByRole('button', { name: 'Check the link' })).toBeEnabled()
  // Staging finding D-3 (15 Dec 2026): once on YouTube the R2 copy is gone, so no dead preview button
  await page.reload()
  const video = page.getByRole('region', { name: 'Video', exact: true })
  await expect(video.getByText('The stored copy was deleted after the transfer to YouTube (video AbCdEfGhI_1). Watch it there.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open the preview' })).toHaveCount(0)
  // Findings of 31 December 2026: "Watch it there" is the way there, readable and with a visible focus ring on navy.
  const watch = video.getByRole('link', { name: 'Watch it there' })
  await expect(watch).toHaveAttribute('href', 'https://www.youtube.com/watch?v=AbCdEfGhI_1')
  await expect(watch).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(video).toHaveClass(/\bon-dark\b/)
  state = transfer('upload_ready', { youtube_id: null })
  await page.reload()
  await expect(video.getByText('The stored copy was deleted after the transfer to YouTube. Watch it there.')).toBeVisible()
  await expect(video.getByRole('link')).toHaveCount(0)
})

test('YouTube page: channel status, connect goes to Google, the outcome is explained, the storage check lists each result', async ({ page }) => {
  const mock = await asPlatformAdmin(page, {
    youtube_connection_status: () => ({ json: [{ status: 'connected', channel_id: 'UCaqsAQSaqsAQSaqsAQSaqs1', channel_title: 'ZZ AQS Channel', connected_at: '2026-12-13T09:00:00Z', connected_by_name: 'ZZ Pat One', last_error: null }] }),
  }, {
    'youtube-connect': () => ({ json: { url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=zz&state=zz' } }),
    'r2-upload': () => ({ json: { ok: false, bucket: 'aqs-staging-video-uploads', checks: [
      { name: 'upload a 1 KiB test object', ok: true, detail: 'HTTP 200' },
      { name: "the key cannot list the account's buckets", ok: false, detail: 'HTTP 200' },
    ] } }),
  })
  await page.route('https://accounts.google.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>ZZ Google</title><h1>ZZ consent</h1>' }))
  await page.goto('/admin/youtube?youtube=wrong-channel')
  await expect(page.getByText(/That Google account is not the AQS channel. Nothing was stored/)).toBeVisible()
  const channel = page.getByRole('region', { name: 'AQS YouTube channel' })
  await expect(channel.getByRole('definition').getByText('Connected', { exact: true })).toBeVisible()
  await expect(channel.getByText(/ZZ AQS Channel \(UCaqsAQSaqsAQSaqsAQSaqs1\)/)).toBeVisible()
  await expect(channel.getByText(/by ZZ Pat One/)).toBeVisible()

  const storage = page.getByRole('region', { name: 'Video storage check' })
  await storage.getByRole('button', { name: 'Run the storage check' }).click()
  await expect(storage.getByText('Some checks failed.', { exact: true })).toBeVisible()
  await expect(storage.getByRole('listitem').filter({ hasText: "account's buckets" }).getByText('Fail')).toBeVisible()
  expect(mock.calls.find((c) => c.name === 'r2-upload')?.body).toEqual({ action: 'selftest' })

  await channel.getByRole('button', { name: 'Reconnect the channel' }).click()
  await page.waitForURL(/accounts\.google\.com/)
  expect(mock.calls.find((c) => c.name === 'youtube-connect')?.body).toEqual({ action: 'start' })
})

test('YouTube page: the parts of each card have room and line up, and an error is directly below the buttons', async ({ page }) => {
  let reachable = true
  await asPlatformAdmin(page, {
    youtube_connection_status: () =>
      reachable
        ? { json: [{ status: 'connected', channel_id: 'UCaqsAQSaqsAQSaqsAQSaqs1', channel_title: 'ZZ AQS Channel', connected_at: '2026-12-13T09:00:00Z', connected_by_name: 'ZZ Pat One', last_error: null }] }
        : { status: 403, json: { code: '42501', message: 'AQS: not permitted' } },
  }, {
    'youtube-connect': () => ({ status: 503, json: { error: { kind: 'unavailable', message: 'ZZ connecting is switched off.' } } }),
    'r2-upload': () => ({ json: { ok: true, bucket: 'aqs-staging-video-uploads', checks: [{ name: 'upload a 1 KiB test object', ok: true, detail: 'HTTP 200' }] } }),
  })
  await page.goto('/admin/youtube')
  const box = async (part: ReturnType<Page['locator']>) => (await part.boundingBox())!
  const gap = async (above: ReturnType<Page['locator']>, below: ReturnType<Page['locator']>) => {
    const top = await box(above)
    return (await box(below)).y - (top.y + top.height)
  }
  const channel = page.getByRole('region', { name: 'AQS YouTube channel' })
  const reconnect = channel.getByRole('button', { name: 'Reconnect the channel' })
  await expect(reconnect).toBeVisible()
  expect(await gap(channel.getByRole('definition').last(), reconnect)).toBeGreaterThanOrEqual(16)
  const heading = await box(channel.getByRole('heading', { name: 'AQS YouTube channel' }))
  for (const part of ['term', 'definition'] as const) expect((await box(channel.getByRole(part).first())).x).toBeCloseTo(heading.x, 0)

  await reconnect.click()
  const problem = channel.getByRole('alert').filter({ hasText: 'ZZ connecting is switched off.' })
  await expect(problem).toBeVisible()
  expect(await gap(reconnect, problem)).toBeGreaterThanOrEqual(16)

  const storage = page.getByRole('region', { name: 'Video storage check' })
  const run = storage.getByRole('button', { name: 'Run the storage check' })
  await run.click()
  const passed = storage.getByText('All 1 checks passed.')
  await expect(passed).toBeVisible()
  expect(await gap(run, storage.getByRole('status').first())).toBeGreaterThanOrEqual(16)
  expect(await gap(passed, storage.getByRole('list'))).toBeGreaterThanOrEqual(16)

  // Without the connection there are no buttons, so the only error is the one about loading it.
  reachable = false
  await page.reload()
  await expect(channel.getByRole('alert')).toContainText('You do not have permission to do that.')
  await expect(reconnect).toHaveCount(0)
})

test('R2 upload: an expired part link gets a fresh link and the part is sent again; nothing is withdrawn', async ({ page }) => {
  const rows = [sub('uploading')]
  let attempts = 0
  await page.route(`${R2}/**`, async (route: Route) => {
    const req = route.request()
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag' }
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'PUT', 'Access-Control-Allow-Headers': '*' } })
    attempts++
    if (req.url().includes('sig=old')) return route.fulfill({ status: 403, headers: cors, body: '<Error><Code>AccessDenied</Code></Error>' })
    return route.fulfill({ status: 200, headers: { ...cors, ETag: '"etag-part-1"' }, body: '' })
  })
  const mock = await openEditor(page, {
    my_video_submissions: () => ({ json: rows }),
    video_upload_status: () => ({ json: [transfer('uploading')] }),
    finish_video_submission: () => {
      rows.splice(0, 1, sub('submitted'))
      return { json: null }
    },
  }, {
    'r2-upload': ({ body }) => {
      const b = body as Record<string, unknown>
      const link = (sig: string) => ({ n: 1, url: `${R2}/aqs-staging-video-uploads/videos/x/${SUB}/v1?partNumber=1&uploadId=up-1&sig=${sig}` })
      if (b.action === 'start') return { json: { upload_id: 'up-1', part_size: 10 * 1024 * 1024, part_count: 1, parts: [link('old')] } }
      if (b.action === 'parts') return { json: { parts: [link('new')] } }
      if (b.action === 'complete') return { json: { ok: true } }
      return { status: 400, json: { error: { kind: 'invalid', message: 'unexpected' } } }
    },
  })
  const form = page.getByRole('form', { name: 'Resume the video upload' })
  await form.locator('input[type=file]').first().setInputFiles(video)
  for (const box of await form.getByRole('checkbox').all()) await box.check()
  await form.getByRole('button', { name: 'Resume upload' }).click()
  await expect(page.getByText('Video submitted for AQS review.')).toBeVisible()
  expect(attempts).toBe(2)
  const actions = mock.calls.filter((c) => c.name === 'r2-upload').map((c) => (c.body as Record<string, unknown>).action)
  expect(actions).toEqual(['start', 'parts', 'complete'])
  expect(mock.calls.some((c) => c.name === 'withdraw_video_submission')).toBe(false)
})

// Staging finding D-1 (15 Dec 2026): resuming with a different file uploaded it in full, the server refused its
// size and the open submission was withdrawn. The same-file check now happens first and keeps the submission.
test('R2 upload: resuming with a different file is refused before any upload, and the submission stays open', async ({ page }) => {
  const rows = [sub('uploading')]
  let puts = 0
  await page.route(`${R2}/**`, (route: Route) => {
    puts++
    return route.fulfill({ status: 500 })
  })
  const mock = await openEditor(page, {
    my_video_submissions: () => ({ json: rows }),
    video_upload_status: () => ({ json: [transfer('uploading')] }),
  })
  const form = page.getByRole('form', { name: 'Resume the video upload' })
  await form.locator('input[type=file]').first().setInputFiles({ name: 'other.mp4', mimeType: 'video/mp4', buffer: Buffer.from('a different, longer video file') })
  for (const box of await form.getByRole('checkbox').all()) await box.check()
  await form.getByRole('button', { name: 'Resume upload' }).click()
  await expect(page.getByText(/Choose the same file to resume: “lecture\.mp4”/)).toBeVisible()
  expect(puts).toBe(0)
  expect(mock.calls.some((c) => c.name === 'r2-upload')).toBe(false)
  expect(mock.calls.some((c) => c.name === 'withdraw_video_submission')).toBe(false)
  await expect(page.getByRole('form', { name: 'Resume the video upload' })).toBeVisible()
})
