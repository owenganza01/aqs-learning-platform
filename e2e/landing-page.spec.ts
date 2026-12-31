import { expect, test } from '@playwright/test'

// Public landing page (redesign, 25 December 2026; decision D46). It replaces Concept C of 10 November 2026.
// Header and mobile menu: public-nav.spec.ts. Live data (featured courses, signed-in header): e2e-live.
// Owner restrictions checked here: no unverified claims, no certificates, no ownership statement or
// dummy company details, the approved blue primary buttons (D41), and no invented content (CM3-7).

const HERO_HEADING = 'Workplace training, all in one place.'

test.describe('landing page content', () => {
  test('renders the hero and the sections in order', async ({ page }) => {
    await page.goto('/')

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(HERO_HEADING)
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
    const headings = await page.getByRole('main').getByRole('heading', { level: 2 }).allTextContents()
    // "Private organization workspaces" waits for its checks (statements C1 and C3). The About AQS block was
    // removed at the client's request (11 November 2026).
    expect(headings).toEqual(['Two ways to use AQS', 'Subjects that matter at work', 'Set up in four steps'])
  })

  test('the two ways lead to the catalog and to the organizations section', async ({ page }) => {
    await page.goto('/')
    const ways = page.getByRole('region', { name: 'Two ways to use AQS' })
    await expect(ways.getByRole('heading', { level: 3 })).toHaveText(['For organizations', 'For learners'])
    await expect(ways.getByRole('link', { name: 'Find a course' })).toHaveAttribute('href', '/catalog')

    await ways.getByRole('link', { name: 'Set up training' }).click()
    await expect(page).toHaveURL(/\/#organizations$/)
    await expect(page.locator('#organizations')).toBeFocused()
    await expect(page.getByRole('heading', { level: 2, name: 'Set up in four steps' })).toBeInViewport()
  })

  test('tells invited staff which address to sign in with', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText(/Invited by your organization\? Sign in with the email address the invitation was sent to\./)).toBeVisible()
  })

  // Redesign (25 December 2026): the hero shows what a learner sees, drawn on the page and marked as an example.
  test('the hero shows an example of the product: marked, silent for assistive technology, and nothing to press', async ({ page }) => {
    await page.goto('/')
    const preview = page.locator('figure[data-product-preview]')
    await expect(preview.locator('figcaption')).toHaveText("An example of a learner's home page on AQS E-Learning.")
    const picture = preview.locator('[aria-hidden="true"]').first()
    await expect(picture.getByText('Example', { exact: true })).toBeVisible()
    await expect(preview.locator('a, button, input, [tabindex]')).toHaveCount(0)
    await expect(page.locator('img[src*="team-working-office"]')).toHaveCount(0)
    // Each course is shown with its own number of lessons.
    for (const progress of ['14 of 27', '6 of 24', '3 of 24']) await expect(picture.getByText(progress, { exact: true })).toBeVisible()
    // It names no person and no organization.
    await expect(picture).not.toContainText(/@|Ltd|Welcome/)
  })

  for (const width of [1920, 1440, 768, 390]) {
    test(`at ${width}px the example sits under the text, inside the page`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/')
      const box = (await page.locator('figure[data-product-preview]').boundingBox())!
      const invited = (await page.getByText(/^Invited by your organization/).boundingBox())!
      expect(box.y).toBeGreaterThanOrEqual(invited.y + invited.height)
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      expect(box.width).toBeLessThanOrEqual(1200)
      expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false)
    })
  }

  test('without published public courses the Courses block shows the subjects and says who the courses are for', async ({ page }) => {
    await page.goto('/')
    const courses = page.locator('#courses')
    // As a screen reader hears it: the lettering inside the artwork is decoration and stays hidden.
    await expect(courses.getByRole('list', { name: 'Subjects' })).toMatchAriaSnapshot(`
      - list "Subjects":
        - /children: equal
        - listitem: Health and safety
        - listitem: Digital responsibility
        - listitem: Environment and resilience
        - listitem: Leadership and people
        - listitem: Quality and operations
        - listitem: Business skills
    `)
    await expect(courses.getByText(/^These courses are for members of an organization\./)).toBeVisible()
    await expect(courses.getByRole('link', { name: 'sign in' })).toHaveAttribute('href', '/sign-in')
    // No launch date or promise
    await expect(courses.getByText(/soon|coming/i)).toHaveCount(0)
  })

  test('shows only cleared statements', async ({ page }) => {
    await page.goto('/')
    const organizations = page.getByRole('article').filter({ has: page.getByRole('heading', { level: 3, name: 'For organizations' }) })
    // C4 is cleared; C2 (publishing approval) and C5 (assign and track) wait for their checks.
    await expect(organizations.getByRole('listitem')).toHaveText(['AQS sets up the workspace with you', 'Invite instructors and staff by link'])
    await expect(page.getByText(/Publish your own courses/)).toHaveCount(0)
    await expect(page.getByText(/who has finished|overdue/i)).toHaveCount(0)
    await expect(page.locator('#organizations').getByRole('listitem')).toHaveCount(4)
    // C1 and C3 are not cleared, so the whole "Private organization workspaces" block is absent.
    await expect(page.getByText('Private organization workspaces')).toHaveCount(0)
    await expect(page.getByText(/checked on the server/)).toHaveCount(0)
    // C6 and C5 are not cleared either.
    await expect(page.getByText('Due dates', { exact: true })).toHaveCount(0)
    await expect(page.getByText(/Marked on the server/)).toHaveCount(0)
    const learners = page.getByRole('article').filter({ has: page.getByRole('heading', { level: 3, name: 'For learners' }) })
    await expect(learners.getByRole('listitem')).toHaveText(['Video and reading lessons', 'Short knowledge checks', 'Pick up where you left off'])
  })

  test('mentions no certificates, messaging, company-email joining or unbuilt actions', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText(/certificate/i)).toHaveCount(0)
    await expect(page.getByText(/messag/i)).toHaveCount(0)
    await expect(page.getByText(/company email|domain/i)).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Continue with Google' })).toHaveCount(0)
    await expect(page.getByRole('list', { name: 'Audiences' })).toHaveCount(0)
    await expect(page.getByText(/Hero image placeholder|Partner 1|Thumbnail placeholder/)).toHaveCount(0)
  })

  test('the organizations section ends with Request a workspace, styled for the light band (WP3)', async ({ page }) => {
    await page.goto('/')
    const section = page.locator('#organizations')
    const request = section.getByRole('link', { name: 'Request a workspace' })
    await expect(request).toHaveAttribute('href', '/request-workspace')
    await expect(section.getByText('AQS reviews every request. Nothing is set up until we have checked it with you.')).toBeVisible()
    await section.screenshot({ path: 'test-results/wp3-screens/landing-organizations-section-1440.png' })
    // The band is light (client request, 11 November 2026), so the standard action-blue primary
    // applies (D41), and the note uses the readable secondary text colour.
    await expect(request).toHaveCSS('background-color', 'rgb(29, 78, 216)')
    await expect(section.getByText('AQS reviews every request.', { exact: false })).toHaveCSS('color', 'rgb(75, 85, 101)')
    await request.click()
    await expect(page).toHaveURL(/\/request-workspace$/)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  test('uses the approved blue primary button: default, hover and pressed, with white text', async ({ page }) => {
    await page.goto('/')
    // On the light page; the hero's own is white on ink (D41, checked in button-styles.spec.ts).
    const primary = page.getByRole('region', { name: 'Two ways to use AQS' }).getByRole('link', { name: 'Set up training', exact: true })
    await expect(primary).toHaveCSS('background-color', 'rgb(29, 78, 216)') // #1D4ED8
    await expect(primary).toHaveCSS('color', 'rgb(255, 255, 255)')
    await primary.hover()
    await expect(primary).toHaveCSS('background-color', 'rgb(30, 64, 175)') // #1E40AF
    await page.mouse.down()
    await expect(primary).toHaveCSS('background-color', 'rgb(30, 58, 138)') // #1E3A8A
    await page.mouse.up()
  })

  test('has no About AQS block (client request, 11 November 2026)', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('#about')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'About AQS' })).toHaveCount(0)
    await expect(page.getByText('Placeholder · Introduction · AQS to supply')).toHaveCount(0)
    await expect(page.getByText(/owned and operated/i)).toHaveCount(0)
  })

  test('the For organizations band uses the light page palette, not a navy block', async ({ page }) => {
    await page.goto('/')
    const band = page.locator('#organizations')
    const [r, g, b] = (await band.evaluate((el) => getComputedStyle(el).backgroundColor)).match(/\d+/g)!.map(Number)
    expect(Math.min(r, g, b), 'a light band').toBeGreaterThan(235)
    await expect(band.getByRole('heading', { level: 2 })).toHaveCSS('color', 'rgb(15, 30, 51)') // --color-text
  })
})

for (const [label, viewport] of [
  ['tablet', { width: 820, height: 1180 }],
  ['mobile', { width: 375, height: 812 }],
] as const) {
  test(`has no horizontal overflow on ${label}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(HERO_HEADING)
    const overflows = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
    expect(overflows).toBe(false)
  })
}
