import { useState } from 'react'
import { ActionMenu, Badge, Button, EmptyState, TextField, highImpact, useConfirm, type MenuAction } from '../../components/ui'
import { useConnection } from '../../components/ui/Button/connection'
import { formatDate } from '../../lib/format-date'
import { AppError } from '../api'
import { domainActions, type OrgDomain } from '../data/domains'
import { domainState } from '../domain-state'
import styles from '../pages/manage/people/People.module.css'
import { useAction, type Resource } from '../useResource'
import { CopyButton } from './CopyButton'
import { ActionFeedback, Loaded } from './States'

/*
 * Company-email domains of one organization (P4: 4-5 Platform Admins, 4-6 Organization Admins; D40).
 * The controls follow the role, but the database decides (0022): AQS adds and checks a domain, turns joining on
 * and off, and removes it; an Organization Admin may only pause and resume joining on a checked domain. Joining
 * gives a Learner membership only.
 */
export type DomainsFor = 'platform' | 'org_admin'

function explanation(d: OrgDomain, platform: boolean): string {
  if (!d.verifiedAt) return platform ? 'Send the three lines below to the organization. Whoever manages its domain adds them there as a DNS record. Then check it here.' : 'AQS still has to confirm that your organization owns this domain. AQS sends you a DNS record to add where your domain is managed.'
  if (!d.admissionEnabled) return platform ? 'The domain is confirmed. Turn on joining when the organization is ready.' : 'AQS has confirmed this domain. Joining isn’t turned on.'
  if (d.admissionPaused) return platform ? 'The organization paused joining. Its admins can resume it.' : 'Nobody new can join with this domain until you resume it.'
  return 'Anyone who signs in with this email domain joins as a learner.'
}

export function EmailDomains({ orgId, list, view }: { orgId: string; list: Resource<OrgDomain[]>; view: DomainsFor }) {
  const platform = view === 'platform'
  const online = useConnection()
  const [domain, setDomain] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const { confirm, dialog } = useConfirm()
  const act = useAction(async (work: () => Promise<unknown>, done: string) => {
    setMessage(null)
    try {
      await work()
    } finally {
      // Read again even when it fails: a failed check is still recorded ("Last checked").
      list.reload()
    }
    setMessage(done)
  })

  const check = (d: OrgDomain) =>
    act.run(async () => {
      const r = await domainActions.verify(d.id)
      if (!r.verified)
        throw new AppError(
          'rule',
          r.outcome === 'error'
            ? `We couldn’t look up ${d.domain} just now. Try again in a few minutes.`
            : `The DNS record for ${d.domain} was not found. A new record can take a few hours to appear, sometimes up to two days. Check that it was added, or try again later.`,
        )
    }, `${d.domain} is confirmed.`)

  const turnOn = (d: OrgDomain) =>
    act.run(async () => {
      const r = await domainActions.verify(d.id, true)
      if (!r.admissionEnabled)
        throw new AppError('rule', r.outcome === 'error' ? `Joining stays off: we couldn’t look up ${d.domain} just now. Try again in a few minutes.` : `Joining stays off: the DNS record for ${d.domain} was not found just now.`)
    }, `People can now join with ${d.domain}. They join as learners.`)

  const turnOff = async (d: OrgDomain) => {
    const ok = await confirm(
      highImpact({
        title: `Turn off joining with ${d.domain}?`,
        happens: 'People who sign in with this domain stop joining the organization automatically.',
        kept: 'Everyone who already joined stays a member.',
        canUndo: true,
        undo: 'You can turn it on again. The DNS record is checked again first.',
        confirmLabel: 'Turn off joining',
      }),
    )
    if (ok) await act.run(() => domainActions.disable(d.id), `Joining is off for ${d.domain}.`)
  }

  const remove = async (d: OrgDomain) => {
    const ok = await confirm(
      highImpact({
        title: `Remove ${d.domain}?`,
        happens: 'The domain is removed from this organization, and nobody can join with it any more.',
        kept: 'Everyone who already joined stays a member.',
        canUndo: false,
        undo: "This can't be undone, but the domain can be added again (with a new DNS record).",
        confirmLabel: 'Remove domain',
      }),
    )
    if (!ok) return
    const result = await act.run(() => domainActions.remove(d.id), `${d.domain} was removed.`)
    // The row and its buttons are gone: keep the keyboard in this part of the page.
    if (result.ok) document.getElementById(`add-domain-${orgId}`)?.focus()
  }

  const platformActions = (d: OrgDomain) => {
    const off = act.busy || !online
    const more: MenuAction[] = [
      ...(d.verifiedAt ? [{ label: 'Check the DNS record again', disabled: off, onSelect: () => void check(d) }] : []),
      { label: 'Remove the domain…', tone: 'danger', disabled: off, onSelect: () => void remove(d) },
    ]
    return (
      <>
        {!d.verifiedAt ? (
          <Button size="sm" variant="secondary" loading={act.busy} onClick={() => void check(d)}>
            Check the record<span className="visually-hidden"> for {d.domain}</span>
          </Button>
        ) : (
          <Button size="sm" variant="secondary" loading={act.busy} onClick={() => void (d.admissionEnabled ? turnOff(d) : turnOn(d))}>
            {d.admissionEnabled ? 'Turn off joining' : 'Turn on joining'}
            <span className="visually-hidden"> with {d.domain}</span>
          </Button>
        )}
        <ActionMenu label={`More actions for ${d.domain}`} items={more} />
      </>
    )
  }

  const adminActions = (d: OrgDomain) =>
    d.verifiedAt && d.admissionEnabled ? (
      <Button
        size="sm"
        variant="secondary"
        loading={act.busy}
        onClick={() =>
          void act.run(
            () => domainActions.setPaused(d.id, !d.admissionPaused),
            d.admissionPaused ? `People can join with ${d.domain} again.` : `Joining is paused for ${d.domain}. People who already joined stay members.`,
          )
        }
      >
        {d.admissionPaused ? 'Resume joining' : 'Pause joining'}
        <span className="visually-hidden"> with {d.domain}</span>
      </Button>
    ) : null

  return (
    <section aria-label="Email domains" className={styles.view}>
      {dialog}
      <ActionFeedback error={act.error} success={message} />
      <Loaded resource={list} label="Loading email domains">
        {(rows) => (
          <div className={styles.panel}>
            {platform ? (
              <form
                aria-label="Add a domain"
                className={styles.addDomain}
                onSubmit={async (event) => {
                  event.preventDefault()
                  const value = domain.trim().toLowerCase()
                  const result = await act.run(() => domainActions.add(orgId, value), `${value} was added. Now send its DNS record to the organization.`)
                  if (result.ok) setDomain('')
                }}
              >
                <TextField id={`add-domain-${orgId}`} label="Domain" placeholder="example.org" value={domain} required onChange={(e) => setDomain(e.target.value)} />
                <Button type="submit" variant="secondary" loading={act.busy}>
                  Add domain
                </Button>
              </form>
            ) : null}
            {rows.length === 0 ? (
              <EmptyState
                title="No email domains"
                description={platform ? 'Add a domain the organization owns, so its staff can join by signing in.' : 'People join through invitations. AQS can add your organization’s domain if you ask.'}
              />
            ) : (
              <ul className={styles.domains}>
                {rows.map((d) => {
                  const state = domainState(d)
                  return (
                    <li key={d.id} className={styles.domain}>
                      <div className={styles.domainText}>
                        <h2 className={styles.domainName}>
                          {d.domain} <Badge tone={state.tone}>{state.label}</Badge>
                        </h2>
                        <p className={styles.quiet}>{explanation(d, platform)}</p>
                        <p className={styles.quiet}>{d.lastCheckedAt ? `Last checked ${formatDate(d.lastCheckedAt)}` : 'Not checked yet'}</p>
                      </div>
                      <div className={styles.domainActions}>{platform ? platformActions(d) : adminActions(d)}</div>
                      {platform && !d.verifiedAt && d.txtName ? (
                        <div className={styles.record}>
                          <dl>
                            <dt>Type</dt>
                            <dd>TXT</dd>
                            <dt>Name</dt>
                            <dd>
                              <code>{d.txtName}</code>
                            </dd>
                            <dt>Value</dt>
                            <dd>
                              <code>{d.txtValue}</code>
                            </dd>
                          </dl>
                          <div>
                            <CopyButton text={`Type: TXT\nName: ${d.txtName}\nValue: ${d.txtValue}`} variant="secondary" size="sm">
                              Copy the record<span className="visually-hidden"> for {d.domain}</span>
                            </CopyButton>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}
      </Loaded>
      <div className={styles.explain}>
        <h2>How joining by email domain works</h2>
        <p className={styles.quiet}>People join as learners only. A domain never gives access to a course, or an instructor or admin role.</p>
        <p className={styles.quiet}>{platform ? 'Turning joining off, or removing the domain, stops new people. Everyone who already joined stays a member.' : 'Pausing stops new people from joining. Everyone who already joined stays a member.'}</p>
        {platform ? null : <p className={styles.quiet}>AQS adds and checks domains. To add or remove one, contact AQS.</p>}
      </div>
    </section>
  )
}
