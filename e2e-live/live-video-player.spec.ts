import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { COURSE, mockSupabase, sessionTables, signIn, type Handler } from './mock-supabase.js'
import { settleAnimations } from '../e2e/settle-animations.js'

// CM2-4 (D39; package part 5): the learner players against the MOCKED Supabase API. YouTube embed
// parameters, title, placeholder and note; stored video with its caption track (served with CORS,
// as the staging test must confirm for real Supabase signed URLs), Retry, and the position kept for the visit (5-6).
// The YouTube frame and the signed media are served by test routes; nothing leaves the machine.

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const VIDEO_LESSON = { id: '00000000-0000-4000-8000-0000000000e9', title: 'ZZ Watching safely', type: 'video', position: 2, is_preview: false }
const course = { ...COURSE, course_modules: [{ ...COURSE.course_modules[0], lessons: [...COURSE.course_modules[0].lessons, VIDEO_LESSON] }] }
const LESSON_URL = `/learn/courses/${COURSE.id}/lessons/${VIDEO_LESSON.id}`
const SIGNED_VIDEO = 'https://media.test/signed/video.wav'
const SIGNED_CAPTIONS = 'https://media.test/signed/captions.vtt'

/** A 3-second silent WAV, so the browser loads real media metadata. */
function silentWav(seconds = 3, rate = 8000): Buffer {
  const data = Buffer.alloc(seconds * rate, 128)
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate, 28)
  header.writeUInt16LE(1, 32)
  header.writeUInt16LE(8, 34)
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

async function openLesson(page: Page, content: { video_path: string | null; youtube_id: string | null }, extra: { rpc?: Record<string, Handler>; functions?: Record<string, Handler>; seconds?: number } = {}) {
  await signIn(page)
  // The YouTube frame and the signed media, answered locally.
  await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>player</title>' }))
  // Signed media with CORS and byte ranges (as Supabase Storage serves them), so it can be seeked.
  await page.route('https://media.test/**', (route) => {
    const captions = new URL(route.request().url()).pathname.endsWith('.vtt')
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Range, Accept-Ranges' }
    if (captions) return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'text/vtt' }, body: 'WEBVTT\n\n00:00.000 --> 00:02.000\nMuraho\n' })
    const wav = silentWav(extra.seconds)
    const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers()['range'] ?? '')
    if (!range) return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes' }, body: wav })
    const start = Number(range[1])
    const end = range[2] ? Math.min(Number(range[2]), wav.length - 1) : wav.length - 1
    return route.fulfill({
      status: 206,
      headers: { ...cors, 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${wav.length}` },
      body: wav.subarray(start, end + 1),
    })
  })
  const mock = await mockSupabase(page, {
    tables: {
      ...sessionTables(),
      courses: () => ({ json: [course] }),
      course_instructor_names: () => ({ json: [{ display_name: 'Dr. Amara N.' }] }),
      enrollments: () => ({ json: [{ id: 'en1', course_id: COURSE.id, status: 'active', source: 'self', enrolled_at: '2026-10-20T00:00:00Z', due_at: null, completed_at: null }] }),
      lesson_progress: () => ({ json: [] }),
      lesson_contents: () => ({ json: [{ lesson_id: VIDEO_LESSON.id, body: '', ...content }] }),
      lesson_resources: () => ({ json: [] }),
    },
    rpc: { lesson_spoken_language: () => ({ json: 'rw' }), ...extra.rpc },
    functions: {
      'media-url': ({ body }) => {
        const kind = (body as { kind: string }).kind
        return { json: { url: kind === 'lesson-captions' ? SIGNED_CAPTIONS : SIGNED_VIDEO, expiresAt: new Date(Date.now() + 9e5).toISOString() } }
      },
      ...extra.functions,
    },
  })
  await page.goto(LESSON_URL)
  await expect(page.getByRole('heading', { name: VIDEO_LESSON.title })).toBeVisible()
  return mock
}

// Issue 25 (31 December 2026): below 1024 px the lesson was only as wide as its longest line, and the video with it.
for (const width of [768, 390])
  test(`a video lesson with a short title fills the page at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await openLesson(page, { video_path: null, youtube_id: 'AbCdEfGhI_1' })
    const outline = (await page.getByRole('button', { name: 'Course content' }).boundingBox())!
    const video = (await page.locator('iframe').boundingBox())!
    expect(video.x).toBeCloseTo(outline.x, 0)
    expect(video.width).toBeCloseTo(outline.width, 0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })

test('YouTube: privacy-enhanced embed with captions in the spoken language, an accessible title and the note', async ({ page }) => {
  await openLesson(page, { video_path: null, youtube_id: 'AbCdEfGhI_1' })
  const frame = page.locator('iframe')
  await expect(frame).toHaveAttribute('title', `Video: ${VIDEO_LESSON.title}`)
  const src = new URL((await frame.getAttribute('src')) ?? '')
  expect(src.origin + src.pathname).toBe('https://www.youtube-nocookie.com/embed/AbCdEfGhI_1')
  expect(Object.fromEntries(src.searchParams)).toEqual({ cc_load_policy: '1', cc_lang_pref: 'rw', hl: 'en', playsinline: '1' })
  await expect(frame).toHaveAttribute('data-loaded', 'true') // the placeholder gives way once the frame has loaded
  await expect(page.getByText('If the video does not play, tell your course team.')).toBeVisible()
})

test('YouTube: without a known language the captions still load, with no language preference', async ({ page }) => {
  await openLesson(page, { video_path: null, youtube_id: 'AbCdEfGhI_1' }, { rpc: { lesson_spoken_language: () => ({ status: 400, json: { code: '42501', message: 'AQS: not permitted' } }) } })
  const src = new URL((await page.locator('iframe').getAttribute('src')) ?? '')
  expect(src.searchParams.get('cc_load_policy')).toBe('1')
  expect(src.searchParams.has('cc_lang_pref')).toBe(false)
})

test('stored video: signed video and caption track (CORS); position kept for the visit only, never in browser storage (5-6)', async ({ page }) => {
  const mock = await openLesson(page, { video_path: `${COURSE.id}/${VIDEO_LESSON.id}/0000-org.mp4`, youtube_id: null })
  const video = page.locator('video')
  await expect(video).toHaveAttribute('crossorigin', 'anonymous')
  await expect(video).toHaveAttribute('aria-label', `Video: ${VIDEO_LESSON.title}`)
  const track = video.locator('track')
  await expect(track).toHaveAttribute('kind', 'captions')
  await expect(track).toHaveAttribute('srclang', 'rw')
  await expect(track).toHaveAttribute('src', SIGNED_CAPTIONS)
  // Both files come from media-url (each request audited by the database); development mode may ask twice.
  expect([...new Set(mock.calls.filter((c) => c.name === 'media-url').map((c) => (c.body as { kind: string }).kind))].sort()).toEqual(['lesson-captions', 'video'])
  // The caption track loaded cross-origin.
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.textTracks[0]?.cues?.length ?? 0)).toBe(1)
  // Pausing keeps the position for this learner and lesson, in memory for the visit.
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(0)
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = 1.5
    v.dispatchEvent(new Event('pause'))
  })
  // Task 5-6 (Cookie Policy: no functional storage): nothing about the video is in browser storage.
  const stored = await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((k) => k.includes('video-position')))
  expect(stored, 'no video position in localStorage or sessionStorage').toEqual([])
  // Leaving the lesson and coming back during the same visit restores the position (1 s).
  const other = page.getByRole('link').filter({ hasText: /./ }).and(page.locator('a[href*="/lessons/"]')).filter({ hasNotText: VIDEO_LESSON.title }).first()
  await other.click()
  await expect(page.getByRole('heading', { name: VIDEO_LESSON.title })).toHaveCount(0)
  await page.locator(`a[href$="/lessons/${VIDEO_LESSON.id}"]`).first().click()
  await expect(page.getByRole('heading', { name: VIDEO_LESSON.title })).toBeVisible()
  await expect.poll(() => page.locator('video').evaluate((v: HTMLVideoElement) => Math.round(v.currentTime))).toBe(1)
  // A reload is a new visit: the position is gone.
  await page.reload()
  await expect(page.getByRole('heading', { name: VIDEO_LESSON.title })).toBeVisible()
  await expect.poll(() => page.locator('video').evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(0)
  expect(await page.locator('video').evaluate((v: HTMLVideoElement) => Math.round(v.currentTime))).toBe(0)
  await expect(page.getByText('If the video does not play, tell your course team.')).toBeVisible()
})

test('stored video: a failure offers Retry, which loads the video again (no page reload)', async ({ page }) => {
  let fail = true
  await openLesson(page, { video_path: `${COURSE.id}/${VIDEO_LESSON.id}/0000-org.mp4`, youtube_id: null }, {
    functions: {
      'media-url': ({ body }) => {
        if (fail) return { status: 503, json: { error: { kind: 'unavailable', message: 'Not now' } } }
        const kind = (body as { kind: string }).kind
        return { json: { url: kind === 'lesson-captions' ? SIGNED_CAPTIONS : SIGNED_VIDEO, expiresAt: new Date(Date.now() + 9e5).toISOString() } }
      },
    },
  })
  await expect(page.getByRole('alert').getByText('The video could not be loaded.')).toBeVisible()
  await expect(page.getByText(/Reload the page/)).toHaveCount(0)
  fail = false
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.locator('video')).toHaveAttribute('src', SIGNED_VIDEO)
})

for (const width of [1440, 390]) {
  test.describe(`learner players at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } })
    for (const kind of ['YouTube', 'stored'] as const) {
      test(`${kind} player has no axe violations and no horizontal scroll`, async ({ page }) => {
        await openLesson(page, kind === 'YouTube' ? { video_path: null, youtube_id: 'AbCdEfGhI_1' } : { video_path: `${COURSE.id}/${VIDEO_LESSON.id}/0000-org.mp4`, youtube_id: null })
        await expect(page.locator(kind === 'YouTube' ? 'iframe' : 'video')).toBeVisible()
        await page.screenshot({ path: `test-results/cm2-4-screens/${kind.toLowerCase()}-player-${width}.png`, fullPage: true })
        await settleAnimations(page)
        const result = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
        expect(result.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
      })
    }
  })
}

/* Issue 102: a renewal of the signed address that fails must not take the video away while the present address works. */
test.describe('stored video: renewing its address', () => {
  const STORED = { video_path: `${COURSE.id}/${VIDEO_LESSON.id}/0000-org.mp4`, youtube_id: null }
  const alert = (page: Page) => page.getByRole('alert').getByText('The video could not be loaded.')
  const state = (page: Page) => page.locator('video').evaluate((v: HTMLVideoElement) => ({ time: v.currentTime, playing: !v.paused, ready: v.readyState > 0, captions: v.textTracks[0]?.mode }))

  /** Addresses that work for 95 seconds, so the page asks for new ones after 35. The page's clock is the test's. */
  async function openWith95Seconds(page: Page) {
    let skipped = 0
    const server = {
      down: false,
      asked: 0,
      wait: async (ms: number) => {
        skipped += ms
        await page.clock.runFor(ms)
      },
    }
    await page.clock.install()
    await openLesson(page, STORED, {
      seconds: 60,
      functions: {
        'media-url': ({ body }) => {
          const kind = (body as { kind: string }).kind
          if (kind === 'video') server.asked++
          if (server.down) return { status: 503, json: { error: { kind: 'unavailable', message: 'Not now' } } }
          return { json: { url: `${kind === 'lesson-captions' ? SIGNED_CAPTIONS : SIGNED_VIDEO}?n=${server.asked}`, expiresAt: new Date(Date.now() + skipped + 95_000).toISOString() } }
        },
      },
    })
    await expect.poll(async () => (await state(page)).ready).toBe(true)
    return server
  }

  test('a failed renewal leaves the video alone and is tried again', async ({ page }) => {
    const server = await openWith95Seconds(page)
    const before = await page.locator('video').getAttribute('src')
    await page.locator('video').evaluate((v: HTMLVideoElement) => void (v.currentTime = 20))
    server.down = true
    const asked = server.asked
    await server.wait(36_000)
    await expect.poll(() => server.asked).toBe(asked + 1)
    await server.wait(11_000)
    await expect.poll(() => server.asked).toBe(asked + 2)
    await expect(alert(page)).toHaveCount(0)
    await expect(page.locator('video')).toHaveAttribute('src', before!)
    server.down = false
    await server.wait(11_000)
    await expect(page.locator('video')).not.toHaveAttribute('src', before!)
    await expect.poll(async () => Math.round((await state(page)).time)).toBe(20)
    await expect(alert(page)).toHaveCount(0)
  })

  test('after the address has run out the failure shows, and Retry goes on playing at the newest position', async ({ page }) => {
    const server = await openWith95Seconds(page)
    await page.locator('video').evaluate(async (v: HTMLVideoElement) => {
      v.muted = true
      v.currentTime = 30
      await v.play()
    })
    await expect.poll(async () => (await state(page)).time).toBeGreaterThan(30.5)
    server.down = true
    for (let step = 0; step < 7; step++) await server.wait(10_000)
    await expect(page.locator('video')).toBeVisible()
    for (let step = 0; step < 4; step++) await server.wait(10_000)
    await expect(alert(page)).toBeVisible()
    server.down = false
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect.poll(async () => (await state(page)).ready).toBe(true)
    await expect.poll(async () => (await state(page)).time).toBeGreaterThan(30.5)
    expect((await state(page)).playing).toBe(true)
  })

  test('captions that were switched off stay off after a renewal and after Retry', async ({ page }) => {
    const server = await openWith95Seconds(page)
    const before = await page.locator('video').getAttribute('src')
    await expect.poll(async () => (await state(page)).captions).toBe('showing')
    await page.locator('video').evaluate((v: HTMLVideoElement) => void (v.textTracks[0].mode = 'disabled'))
    await server.wait(36_000)
    await expect(page.locator('video')).not.toHaveAttribute('src', before!)
    await expect.poll(async () => (await state(page)).ready).toBe(true)
    await server.wait(1_000)
    await page.waitForTimeout(500)
    expect((await state(page)).captions).toBe('disabled')

    server.down = true
    for (let step = 0; step < 11; step++) await server.wait(10_000)
    await expect(alert(page)).toBeVisible()
    server.down = false
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect.poll(async () => (await state(page)).ready).toBe(true)
    await page.waitForTimeout(500)
    expect((await state(page)).captions).toBe('disabled')
  })
})

/* Issue 99: the box's padding is for its texts; around a stored video it was a blue border. */
test.describe('stored video: its box', () => {
  const STORED = { video_path: `${COURSE.id}/${VIDEO_LESSON.id}/0000-org.mp4`, youtube_id: null }
  for (const width of [1280, 390])
    test(`the video fills its box at ${width} px, and the focus ring around it is not cut off`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await openLesson(page, STORED)
      const video = page.locator('video')
      const box = video.locator('..')
      await expect(video).toBeVisible()
      const [inner, outer] = [(await video.boundingBox())!, (await box.boundingBox())!]
      expect(inner.width).toBeCloseTo(outer.width, 0)
      expect(inner.height).toBeCloseTo(outer.height, 0)
      expect(await video.evaluate((v) => getComputedStyle(v).borderRadius)).not.toBe('0px')
      await expect(box).toHaveCSS('overflow', 'visible')
    })

  test('the box of a failed video keeps the room around its text', async ({ page }) => {
    await openLesson(page, STORED, { functions: { 'media-url': () => ({ status: 503, json: { error: { kind: 'unavailable', message: 'Not now' } } }) } })
    await expect(page.getByRole('alert').filter({ hasText: 'The video could not be loaded.' })).toHaveCSS('padding', '24px')
  })
})

/* Issue 98: captions that don't load are missed by the people who need them, so the page says it and offers them again. */
test.describe('stored video: captions that do not load', () => {
  const STORED = { video_path: `${COURSE.id}/${VIDEO_LESSON.id}/0000-org.mp4`, youtube_id: null }
  const notice = (page: Page) => page.getByRole('status').filter({ hasText: 'The captions could not be loaded.' })
  const again = (page: Page) => notice(page).getByRole('button', { name: 'Try again' })
  const captions = (page: Page) => page.locator('video').evaluate((v: HTMLVideoElement) => `${v.textTracks[0]?.mode}, ${v.textTracks[0]?.cues?.length ?? 0}`)

  /** `server.down`: the address of the captions is refused; the video's own address always comes. */
  async function open(page: Page, server: { down: boolean; url: string }) {
    const mock = await openLesson(page, STORED, {
      seconds: 60,
      functions: {
        'media-url': ({ body }) => {
          const ofCaptions = (body as { kind: string }).kind === 'lesson-captions'
          if (ofCaptions && server.down) return { status: 503, json: { error: { kind: 'unavailable', message: 'Not now' } } }
          return { json: { url: ofCaptions ? server.url : SIGNED_VIDEO, expiresAt: new Date(Date.now() + 9e5).toISOString() } }
        },
      },
    })
    return () => mock.calls.filter((c) => c.name === 'media-url').map((c) => (c.body as { kind: string }).kind)
  }

  test('the page says so under the video; Try again brings them while the video goes on playing', async ({ page }) => {
    const server = { down: true, url: SIGNED_CAPTIONS }
    const asked = await open(page, server)
    const video = page.locator('video')
    await expect(notice(page)).toBeVisible()
    await settleAnimations(page)
    const [box, banner, line] = [(await video.boundingBox())!, (await notice(page).boundingBox())!, (await page.getByText('If the video does not play, tell your course team.').boundingBox())!]
    expect(banner.y - (box.y + box.height)).toBeCloseTo(8, 0)
    expect(line.y - (banner.y + banner.height)).toBeCloseTo(8, 0)
    const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
    expect(axe.violations.map((v) => v.id)).toEqual([])

    await video.evaluate(async (v: HTMLVideoElement) => {
      v.muted = true
      v.currentTime = 20
      await v.play()
    })
    // Refused once more: the message stays, and so does the video.
    const before = asked().length
    await again(page).click()
    await expect.poll(() => asked().length).toBe(before + 1)
    await expect(again(page)).toBeEnabled()

    server.down = false
    await again(page).click()
    await expect(notice(page)).toHaveCount(0)
    await expect.poll(() => captions(page)).toBe('showing, 1')
    await expect(video).toBeFocused()
    expect(asked().slice(before)).toEqual(['lesson-captions', 'lesson-captions'])
    await expect(video).toHaveAttribute('src', SIGNED_VIDEO)
    const now = await video.evaluate((v: HTMLVideoElement) => ({ time: v.currentTime, playing: !v.paused }))
    expect(now.playing).toBe(true)
    expect(now.time).toBeGreaterThan(20)
  })

  test('a captions file that does not arrive says so too, and can be asked for again', async ({ page }) => {
    let missing = true
    const headers = { 'Access-Control-Allow-Origin': '*' }
    await page.route('https://captions.test/**', (route) =>
      missing
        ? route.fulfill({ status: 400, headers, json: { statusCode: '404', error: 'not_found', message: 'Object not found' } })
        : route.fulfill({ status: 200, headers, contentType: 'text/vtt', body: 'WEBVTT\n\n00:00.000 --> 00:02.000\nMuraho\n' }),
    )
    await open(page, { down: false, url: 'https://captions.test/captions.vtt' })
    await expect(notice(page)).toBeVisible()
    await expect(page.locator('video')).toBeVisible()
    missing = false
    await again(page).click()
    await expect(notice(page)).toHaveCount(0)
    await expect.poll(() => captions(page)).toBe('showing, 1')
  })
})
