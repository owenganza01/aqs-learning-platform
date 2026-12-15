import { useSearchParams } from 'react-router'
import { PageHeader } from '../../../components/layout/PageHeader'
import { Badge, Banner, Button, Card, CardHeader, highImpact, useConfirm } from '../../../components/ui'
import sectionStyles from '../../../pages/PlatformAdminSectionPages.module.css'
import styles from '../teach/CourseEditor.module.css'
import { ActionFeedback, Loaded } from '../../components/States'
import { LiveShell } from '../../components/LiveShell'
import { r2SelfTest, type SelfTestResult } from '../../data/r2-upload'
import { channelConnection, connectChannelUrl, CONNECT_OUTCOME, disconnectChannel } from '../../data/youtube-channel'
import { platformShell } from '../../navigation'
import { useAction, useResource } from '../../useResource'
import { formatDateTime } from '../../../lib/format-date'
import { useState } from 'react'

/*
 * YouTube and video storage at /admin/youtube (migration 0032; Platform Admins). Not designed in Figma:
 * a proposal in the platform pages' layout.
 *   - The AQS YouTube channel: connect (Google consent, through youtube-connect), see which channel is
 *     connected and by whom, disconnect. The permission itself stays in Supabase Vault.
 *   - Video storage check: runs the R2 self-test in the deployed r2-upload function and shows pass/fail
 *     per check. No key, address or file content is ever shown.
 * The database decides who may do this; other people get its refusal.
 */

const STATUS = {
  connected: { tone: 'success' as const, label: 'Connected' },
  broken: { tone: 'danger' as const, label: 'Needs reconnecting' },
  disconnected: { tone: 'neutral' as const, label: 'Not connected' },
}

export default function LiveVideoStorage() {
  const [params] = useSearchParams()
  const outcome = CONNECT_OUTCOME[params.get('youtube') ?? ''] ?? null
  return (
    <LiveShell shell={platformShell()}>
      <PageHeader title="YouTube and video storage" description="The AQS YouTube channel that public-course videos are published to, and the temporary video store." />
      <div className={styles.stack}>
        {outcome ? <Banner tone={outcome.tone}>{outcome.text}</Banner> : null}
        <Channel />
        <StorageCheck />
      </div>
    </LiveShell>
  )
}

function Channel() {
  const conn = useResource(channelConnection, 'youtube-connection')
  const { confirm, dialog } = useConfirm()
  const act = useAction(async (work: () => Promise<unknown>) => {
    await work()
    conn.reload()
  })
  return (
    <Card as="section" padding="md" aria-labelledby="yt-channel">
      {dialog}
      <CardHeader title={<span id="yt-channel">AQS YouTube channel</span>} subtitle="Approved videos are uploaded here as Unlisted, then attached to their lessons after AQS confirms them." headingLevel="h2" size="md" />
      <ActionFeedback error={act.error} success={null} />
      <Loaded resource={conn} label="Loading the channel connection">
        {(c) => (
          <>
            <dl className={sectionStyles.list}>
              <div>
                <dt className={sectionStyles.muted}>Status</dt>
                <dd>
                  <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge>
                </dd>
              </div>
              {c.channelTitle ? (
                <div>
                  <dt className={sectionStyles.muted}>Channel</dt>
                  <dd>
                    {c.channelTitle} ({c.channelId})
                  </dd>
                </div>
              ) : null}
              {c.connectedAt ? (
                <div>
                  <dt className={sectionStyles.muted}>Connected</dt>
                  <dd>
                    {formatDateTime(c.connectedAt)}
                    {c.connectedByName ? ` by ${c.connectedByName}` : ''}
                  </dd>
                </div>
              ) : null}
            </dl>
            {c.status === 'broken' && c.lastError ? <Banner tone="danger">{c.lastError}</Banner> : null}
            <div className={styles.row}>
              <Button
                size="sm"
                loading={act.busy}
                onClick={() =>
                  void act.run(async () => {
                    window.location.assign(await connectChannelUrl())
                  })
                }
              >
                {c.status === 'connected' ? 'Reconnect the channel' : 'Connect the AQS channel'}
              </Button>
              {c.status !== 'disconnected' ? (
                <Button
                  variant="text"
                  size="sm"
                  disabled={act.busy}
                  onClick={async () => {
                    if (
                      await confirm(
                        highImpact({
                          title: 'Disconnect the AQS YouTube channel?',
                          happens: 'AQS stops uploading approved videos until the channel is connected again. Videos already on YouTube stay there.',
                          kept: 'Approved videos waiting to upload are kept in storage.',
                          canUndo: true,
                          undo: 'Connect the channel again at any time.',
                          confirmLabel: 'Disconnect',
                        }),
                      )
                    )
                      void act.run(disconnectChannel)
                  }}
                >
                  Disconnect
                </Button>
              ) : null}
            </div>
            <p className={sectionStyles.muted}>Sign in to Google with the account that owns the AQS channel. Any other channel is refused and nothing is stored.</p>
          </>
        )}
      </Loaded>
    </Card>
  )
}

function StorageCheck() {
  const [result, setResult] = useState<SelfTestResult | null>(null)
  const run = useAction(async () => {
    setResult(null)
    setResult(await r2SelfTest())
  })
  return (
    <Card as="section" padding="md" aria-labelledby="r2-check">
      <CardHeader
        title={<span id="r2-check">Video storage check</span>}
        subtitle="Checks the temporary video store from the server: a test file is written, read back, deleted, and the access limits are confirmed."
        headingLevel="h2"
        size="md"
      />
      <ActionFeedback error={run.error} success={null} />
      <div className={styles.row}>
        <Button variant="secondary" size="sm" loading={run.busy} onClick={() => void run.run()}>
          Run the storage check
        </Button>
      </div>
      {result ? (
        <div role="status">
          <Banner tone={result.ok ? 'success' : 'danger'}>{result.ok ? `All ${result.checks.length} checks passed for ${result.bucket}.` : `Some checks failed for ${result.bucket}.`}</Banner>
          <ul className={sectionStyles.list}>
            {result.checks.map((c) => (
              <li key={c.name}>
                <Badge tone={c.ok ? 'success' : 'danger'}>{c.ok ? 'Pass' : 'Fail'}</Badge> {c.name} <span className={sectionStyles.muted}>({c.detail})</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  )
}
