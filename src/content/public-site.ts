/*
 * Public site content gates (landing page Concept C, approved by the owner on 10 November 2026).
 *
 * The approved design includes pages and statements whose content is not cleared for publication
 * yet. Each gate below says what must happen before it may be switched on. Switching one on is an
 * owner decision recorded in the task list; nothing here is changed to make a design look complete.
 */

/**
 * About AQS and Contact (owner decision, 10 November 2026): the pages are implemented, but their
 * public navigation links stay hidden until the owner approves the actual company text and contact
 * details. Until then the pages exist only in development builds, with clearly marked placeholders,
 * and production builds register no /about or /contact route.
 */
export const ABOUT_AND_CONTACT_APPROVED = true

/**
 * "Request a workspace" form (task 3-3): built 10 November 2026, so its links appear. It needs
 * migration 0021 and the organisation-request Edge Function on the same site (staging update
 * pack 2); until both are there the form says requests can't be sent right now.
 */
export const REQUEST_WORKSPACE_AVAILABLE = true

/**
 * Terms of Use, Privacy Policy and Cookie Policy pages (tasks 5-1 to 5-5): built 15 November 2026 from
 * the documents the owner supplied that day (content/legal), so their links appear.
 */
export const LEGAL_PAGES_AVAILABLE = true

/**
 * PROVISIONAL (owner instruction, 15 November 2026): the supplied legal documents are not the final
 * approved versions. While this is false every legal page says so, outside the document text. Only the
 * owner sets it to true, after the final documents replace the provisional ones (docs/legal/README.md)
 * and legal approval is given. It is separate from "the pages are built".
 */
export const LEGAL_CONTENT_FINAL = false

/**
 * Sign-in notice (task 2-3). PROVISIONAL wording, accepted by the owner as a stand-in on 15 November
 * 2026; the owner sets the real sentence later. It only restates Terms 1.2 and 4.1. `before`, the two
 * link labels and the text between and after them make one sentence.
 */
export const SIGN_IN_NOTICE = {
  provisional: true,
  beforeTerms: 'By signing in, you agree to the ',
  termsLabel: 'Terms of Use',
  afterTerms: ' and confirm that you are at least 18 years of age. See the ',
  privacyLabel: 'Privacy Policy',
  afterPrivacy: ' for how AQS handles personal data.',
} as const

/**
 * Where the About AQS and Contact pages exist: development builds (with labelled sample content, owner
 * instruction 15 November 2026) and, once the owner approves the real content, every build. The public
 * header and footer show the two links only where this is true, so no build links to a missing page.
 * It must stay a build-time constant (see LiveApp.tsx).
 */
export const INFO_PAGES_AVAILABLE: boolean = import.meta.env.DEV || ABOUT_AND_CONTACT_APPROVED

/** The /get-started page (tasks 2-1 and 2-5): built 10 November 2026; every "Get started" opens it. */
export const GET_STARTED_PAGE_AVAILABLE = true

/** Development builds show the About and Contact pages with placeholders, for design review only. */
export const SHOW_INFO_PAGE_PREVIEWS = import.meta.env.DEV && !ABOUT_AND_CONTACT_APPROVED

/*
 * Public statements reviewed in the landing page proposal (Revision 2, section 9). A statement is
 * shown only when `cleared` is true. The owner's restriction of 10 November 2026: no security,
 * privacy or product-capability claim is published before it passes its required checks.
 */
export type PublicClaimId = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7'

export const PUBLIC_CLAIMS: Record<PublicClaimId, { cleared: boolean; needs: string }> = {
  C1: { cleared: false, needs: 'Signed-in isolation check (PRES-4), security review (Q-7), legal check against the Privacy Policy' },
  C2: { cleared: false, needs: 'Check of the publication approval rule on the test website' },
  C3: { cleared: false, needs: 'Confirmation of the production sign-in setup' },
  C4: { cleared: true, needs: 'Owner approval of the wording (given 10 November 2026); never say that invitations are emailed' },
  C5: { cleared: false, needs: 'Organization Admin walkthrough with demo data (PRES-4, PRES-5)' },
  C6: { cleared: false, needs: 'Check of quiz marking on the test website' },
  C7: { cleared: true, needs: 'Owner approval of the wording (given 10 November 2026)' },
}

export function claimCleared(id: PublicClaimId): boolean {
  return PUBLIC_CLAIMS[id].cleared
}

/*
 * Company information for the About AQS and Contact pages. Every value is null until the owner
 * supplies approved text. A null value shows a marked placeholder in development builds and nothing
 * in production. Never put sample or dummy values here: whatever is set here is published.
 */
export const ABOUT_CONTENT: {
  /** Official name and approved ownership wording (owner decision A3 is still open). */
  ownershipLine: string | null
  introduction: string | null
  mission: string | null
  purpose: string | null
} = {
  ownershipLine: 'African Quantitative Sciences (AQS)',
  introduction:
    'AQS helps organizations build practical skills in data and quantitative methods. AQS E-Learning is where that training happens online, for client organizations and for individual learners.',
  mission: 'To make clear, practical training available to every team and learner we work with, wherever they are.',
  purpose:
    'We built AQS E-Learning so that an organization can train its people in a private workspace, and anyone can take open courses, with a single account and one place to track progress.',
}

export const CONTACT_CONTENT: {
  email: string | null
  /** With country code, e.g. as AQS wants it shown. */
  phone: string | null
  address: string | null
  /** When AQS replies, only if AQS wants it published. */
  replyTimes: string | null
} = {
  // Owner decision, 21 December 2026: these are the approved public contact details. The phone is shown
  // exactly as the owner wrote it.
  email: 'ganzaowen23@gmail.com',
  phone: '0780803666',
  address: 'Kigali, Rwanda',
  replyTimes: 'We reply on working days, Monday to Friday, 08:00 to 17:00 (Kigali time).',
}

/*
 * Platform navigation tutorials on the Courses page (client request, 11 November 2026). Public: no
 * sign-in is needed to watch them. `youtubeId` stays null until AQS supplies the approved video,
 * published on the AQS YouTube channel after AQS review (D39). Never put a sample or unrelated video
 * id here: whatever is set here is published. Until then the tutorial shows as "Coming later".
 */
export type PlatformTutorial = {
  id: 'learner' | 'org-admin'
  title: string
  description: string
  /** Spoken language of the video, for the caption preference (D39: every video has captions). */
  spokenLanguage: string
  youtubeId: string | null
  /** Running time shown on the poster, as YouTube reports it (checked 24 December 2026). */
  duration: string | null
}

export const PLATFORM_TUTORIALS: PlatformTutorial[] = [
  {
    id: 'learner',
    title: 'Getting around AQS as a learner',
    description: 'Find a course, enroll, and work through its lessons and quizzes.',
    spokenLanguage: 'en',
    // Owner, 21 December 2026: interim clip on the AQS channel (Unlisted) until the real walkthroughs exist.
    // Phase 2 W14: this is the clip YouTube titles "Getting around AQS as a learner".
    youtubeId: 'EVS42AWrRtM',
    duration: '0:31',
  },
  {
    id: 'org-admin',
    title: 'Getting around AQS as an Organization Admin',
    description: "Manage your organization's workspace: members, invitations and course assignments.",
    spokenLanguage: 'en',
    // Owner, 21 December 2026: interim clip on the AQS channel (Unlisted) until the real walkthroughs exist.
    // Phase 2 W14: this is the clip YouTube titles "Getting around AQS as an Organization Admin".
    youtubeId: 'LITNVRHwjdw',
    duration: '0:31',
  },
]
