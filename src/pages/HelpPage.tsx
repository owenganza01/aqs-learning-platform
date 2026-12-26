import { Link } from 'react-router'
import { PublicLayout } from '../components/layout/PublicLayout'
import { Card, CardHeader } from '../components/ui'
import { CONTACT_CONTENT, LEGAL_PAGES_AVAILABLE } from '../content/public-site'
import { publicHeaderNav } from '../lib/public-navigation'
import { LIVE_MODE } from '../live/mode'

export default function HelpPage() {
  return (
    <PublicLayout navItems={publicHeaderNav()}>
      <div style={{ maxWidth: 880, margin: '0 auto', padding: 'var(--space-48) var(--space-24)' }}>
        <header style={{ marginBottom: 'var(--space-32)' }}>
          <h1 className="text-h1" style={{ margin: '0 0 var(--space-8)' }}>Help & Support</h1>
          <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-body-lg)', margin: 0 }}>
            Find answers to common questions about courses, accounts, workspaces, and certificates.
          </p>
        </header>

        <div style={{ display: 'grid', gap: 'var(--space-24)' }}>
          <Card padding="md">
            <CardHeader title="Getting started as a learner" size="sm" />
            <p style={{ color: 'var(--color-text)', margin: '0 0 var(--space-12)' }}>
              Explore available courses in our <Link to="/catalog" style={{ color: 'var(--color-blue)', fontWeight: 600 }}>public course catalog</Link>. Once enrolled, access all your progress and lessons directly from your <Link to="/learn" style={{ color: 'var(--color-blue)', fontWeight: 600 }}>learner dashboard</Link>.
            </p>
          </Card>

          <Card padding="md">
            <CardHeader title="Organization workspaces and invitations" size="sm" />
            <p style={{ color: 'var(--color-text)', margin: '0 0 var(--space-12)' }}>
              If your team invited you to an organization workspace, click the invitation link received via email. For organizations seeking a dedicated training environment, you can <Link to="/request-workspace" style={{ color: 'var(--color-blue)', fontWeight: 600 }}>request a workspace</Link>.
            </p>
          </Card>

          {LIVE_MODE ? (
            <Card padding="md">
              <CardHeader title="Certificates" size="sm" />
              <p style={{ color: 'var(--color-text)', margin: '0 0 var(--space-12)' }}>
                Your certificates are in your <Link to="/certificates" style={{ color: 'var(--color-blue)', fontWeight: 600 }}>learning area</Link>. If someone shows you an AQS certificate, you can <Link to="/verify-certificate" style={{ color: 'var(--color-blue)', fontWeight: 600 }}>check a certificate</Link> using the ID printed on it.
              </p>
            </Card>
          ) : null}

          <Card padding="md">
            <CardHeader title="Account and sign-in support" size="sm" />
            <p style={{ color: 'var(--color-text)', margin: '0 0 var(--space-12)' }}>
              Sign in using your email address and password or Google authentication. If you need further assistance or need to report an issue, please reach out to our team.{' '}
              {/* Owner decision, 21 December 2026: the approved contact email (no placeholder before that). */}
              {CONTACT_CONTENT.email ? (
                <a href={`mailto:${CONTACT_CONTENT.email}`} style={{ color: 'var(--color-blue)', fontWeight: 600 }}>
                  {CONTACT_CONTENT.email}
                </a>
              ) : (
                <strong>Contact details coming soon.</strong>
              )}
            </p>
          </Card>

          {LEGAL_PAGES_AVAILABLE ? (
            <Card padding="md">
              <CardHeader title="Legal & Privacy" size="sm" />
              <p style={{ color: 'var(--color-text)', margin: '0 0 var(--space-12)' }}>
                Read our{' '}
                <Link to="/terms" style={{ color: 'var(--color-blue)', fontWeight: 600 }}>
                  Terms of Use
                </Link>
                ,{' '}
                <Link to="/privacy" style={{ color: 'var(--color-blue)', fontWeight: 600 }}>
                  Privacy Policy
                </Link>
                , and{' '}
                <Link to="/cookies" style={{ color: 'var(--color-blue)', fontWeight: 600 }}>
                  Cookie Policy
                </Link>
                .
              </p>
            </Card>
          ) : null}
        </div>
      </div>
    </PublicLayout>
  )
}
