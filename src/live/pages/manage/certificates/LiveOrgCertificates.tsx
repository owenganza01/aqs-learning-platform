import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { PageHeader } from '../../../../components/layout/PageHeader'
import { Badge, Banner, Button, ButtonLink, EmptyState, Pagination, Select, Table, Tabs, TextField, highImpact, useConfirm, usePagination, type TableColumn } from '../../../../components/ui'
import { NotFound } from '../../../../pages/NotFound'
import { certificateStatus, isIssued } from '../../../certificate-model'
import { ListPanel } from '../../../components/ListPanel/ListPanel'
import { LiveShell } from '../../../components/LiveShell'
import { ActionFeedback, ErrorBanner, Loaded, LoadingBlock } from '../../../components/States'
import { UnsavedChanges } from '../../../components/UnsavedChanges'
import { certificateFileUrl, downloadCertificate, listTemplates, orgCertificates, templateActions, type CertificateTemplate, type OrgCertificate } from '../../../data/certificates'
import { formatCompletionDate, formatDate } from '../../../learner-model'
import { orgAdminShell } from '../../../navigation'
import { useCurrentOrg } from '../../../org-context'
import { useAction, useResource } from '../../../useResource'
import { AddDesignDialog } from './AddDesignDialog'
import { DesignEditor } from './DesignEditor'
import styles from './Certificates.module.css'

/*
 * Certificates at /o/:orgSlug/manage/certificates (0026, A11; redesign, 26 December 2026, Figma page 12, K5 to K7).
 * Two jobs that used to be one long page: the certificates issued, looked up every week, and the designs, set up
 * once. Each design opens in its own editor (/manage/certificates/:designId). The database decides every permission,
 * issues certificates by itself when a member completes a course, and lists current members only (G1, P7).
 */
const KIND_LABEL = { pdf: 'PDF', png: 'PNG image', jpeg: 'JPEG image' } as const
const PAGE_SIZE = 20

export default function LiveOrgCertificates() {
  const org = useCurrentOrg()
  const { designId } = useParams()
  return (
    <LiveShell shell={orgAdminShell(org.slug, org.name)}>
      <UnsavedChanges message="Your changes to this certificate design aren't saved yet.">{designId ? <DesignPage key={designId} id={designId} /> : <CertificatesPage />}</UnsavedChanges>
    </LiveShell>
  )
}

function DesignPage({ id }: { id: string }) {
  const org = useCurrentOrg()
  const designs = useResource(() => listTemplates(org.id), `t:${org.id}`, { keepOnReloadError: true })
  if (designs.state === 'loading') return <LoadingBlock label="Loading the design" shape="editor" />
  if (designs.state === 'error') return <ErrorBanner error={designs.error} onRetry={designs.reload} />
  const design = designs.data?.find((t) => t.id === id)
  if (!design) return <NotFound />
  return <DesignEditor design={design} org={org} onSaved={designs.reload} />
}

function CertificatesPage() {
  const org = useCurrentOrg()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [adding, setAdding] = useState(false)
  const designs = useResource(() => listTemplates(org.id), `t:${org.id}`)
  const issued = useResource(() => orgCertificates(org.id), `c:${org.id}`)
  const base = `/o/${org.slug}/manage/certificates`

  const none = designs.state === 'ready' && designs.data?.length === 0
  // Before there is a design or a certificate, adding a design is the only thing to do here.
  const empty = none && issued.state === 'ready' && !issued.data?.length
  const view = params.get('tab') === 'designs' || (params.get('tab') === null && empty) ? 'designs' : 'issued'
  const noneInUse = designs.state === 'ready' && designs.data !== null && !designs.data.some((t) => t.isActive)

  if (designs.state === 'ready' && designs.data === null) {
    return (
      <>
        <PageHeader title="Certificates" />
        <Banner tone="info">Certificates are not available yet.</Banner>
      </>
    )
  }

  return (
    <>
      <PageHeader
        title="Certificates"
        description="Learners get one by email as soon as they complete a course."
        actions={
          <Button iconStart="plus" onClick={() => setAdding(true)}>
            Add a design
          </Button>
        }
      />
      {adding ? <AddDesignDialog orgId={org.id} onAdded={(id) => navigate(`${base}/${id}`, { state: { added: true } })} onClose={() => setAdding(false)} /> : null}
      {noneInUse ? (
        <div className={styles.notice}>
          <Banner
            tone="warning"
            action={
              view === 'issued' && !none ? (
                <Button size="sm" variant="secondary" onClick={() => setParams({ tab: 'designs' }, { replace: true })}>
                  Choose a design
                </Button>
              ) : undefined
            }
          >
            No design is in use, so learners who finish a course now get no certificate.
          </Banner>
        </div>
      ) : null}
      <Tabs
        label="Certificates"
        value={view}
        onChange={(id) => setParams({ tab: id }, { replace: true })}
        items={[
          {
            id: 'issued',
            label: 'Issued',
            count: issued.state === 'ready' ? (issued.data?.length ?? 0) : undefined,
            content: (
              <Loaded resource={issued} label="Loading certificates" loading="table">
                {(rows) => <Issued rows={rows ?? []} />}
              </Loaded>
            ),
          },
          {
            id: 'designs',
            label: 'Designs',
            count: designs.state === 'ready' ? (designs.data?.length ?? 0) : undefined,
            content: (
              <Loaded resource={designs} label="Loading designs" loading="cards">
                {(list) => <Designs list={list ?? []} base={base} onChanged={designs.reload} />}
              </Loaded>
            ),
          },
        ]}
      />
    </>
  )
}

function Issued({ rows }: { rows: OrgCertificate[] }) {
  const [query, setQuery] = useState('')
  const [course, setCourse] = useState('')
  const [fetching, setFetching] = useState<string | null>(null)
  const download = useAction((id: string) => downloadCertificate(id))
  const courses = [...new Set(rows.map((c) => c.courseTitle))].sort((a, b) => a.localeCompare(b))
  const needle = query.trim().toLowerCase()
  const visible = rows.filter((c) => (course === '' || c.courseTitle === course) && (needle === '' || c.participantName.toLowerCase().includes(needle) || c.code.toLowerCase().includes(needle)))
  const paged = usePagination(visible, PAGE_SIZE, `${course}|${needle}`)

  const columns: Array<TableColumn<OrgCertificate>> = [
    { key: 'name', header: 'Learner', render: (c) => <span className={styles.strong}>{c.participantName}</span> },
    { key: 'course', header: 'Course', render: (c) => c.courseTitle },
    { key: 'completed', header: 'Completed', render: (c) => formatCompletionDate(c.completedAt) },
    {
      key: 'status',
      header: 'Status',
      render: (c) => {
        const s = certificateStatus(c.status === 'failed' && c.attempts < 5 ? 'pending' : c.status)
        return <Badge tone={s.tone}>{s.label}</Badge>
      },
    },
    { key: 'code', header: 'Certificate ID', render: (c) => <span className={styles.code}>{c.code}</span> },
    {
      key: 'actions',
      header: 'Actions',
      hideHeader: true,
      align: 'right',
      render: (c) =>
        isIssued(c.status) ? (
          <Button
            variant="text"
            size="sm"
            iconStart="download"
            loading={download.busy && fetching === c.id}
            onClick={() => {
              setFetching(c.id)
              void download.run(c.id)
            }}
            aria-label={`Download the certificate of ${c.participantName} for ${c.courseTitle}`}
          >
            Download
          </Button>
        ) : null,
    },
  ]
  return (
    <div className={styles.stack}>
      <ActionFeedback error={download.error} />
      <ListPanel
        label="Certificates issued"
        toolbar={
          rows.length > 0 ? (
            <>
              <TextField id="certificate-search" label="Search by learner or certificate ID" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
              {courses.length > 1 ? (
                <Select id="certificate-course" label="Course" value={course} onChange={(e) => setCourse(e.target.value)} options={[{ value: '', label: 'Every course' }, ...courses.map((t) => ({ value: t, label: t }))]} />
              ) : null}
            </>
          ) : undefined
        }
      >
        <Table
          caption="Certificates issued"
          columns={columns}
          rows={paged.items}
          getRowKey={(c) => c.id}
          emptyMessage={
            rows.length === 0 ? (
              <EmptyState title="No certificates yet" description="They appear here when members complete a course while a design is in use." />
            ) : (
              <EmptyState title="No certificates match" description="Try another name or certificate ID, or choose every course." />
            )
          }
        />
        <Pagination label="Certificates issued" noun="certificates" singular="certificate" page={paged.page} pageCount={paged.pageCount} start={paged.start} end={paged.end} total={paged.total} onPageChange={paged.setPage} />
      </ListPanel>
      <p className={styles.quiet}>This list shows your current members only.</p>
    </div>
  )
}

function Designs({ list, base, onChanged }: { list: CertificateTemplate[]; base: string; onChanged: () => void }) {
  const [message, setMessage] = useState<string | null>(null)
  const { confirm, dialog } = useConfirm()
  const act = useAction(async (work: () => Promise<unknown>, done: string) => {
    setMessage(null)
    await work()
    setMessage(done)
    onChanged()
  })
  const stop = async (t: CertificateTemplate) => {
    const ok = await confirm(
      highImpact({
        title: `Stop using ${t.name}?`,
        happens: 'Learners who complete a course from now on get no certificate, until you use a design again.',
        kept: 'Certificates already issued stay as they are.',
        canUndo: true,
        undo: 'You can use this design again at any time. Learners who finished in between still have no certificate.',
        confirmLabel: 'Stop using it',
      }),
    )
    if (ok) await act.run(() => templateActions.deactivate(t.id), `${t.name} is no longer in use. Learners who finish now get no certificate.`)
  }

  if (list.length === 0) return <EmptyState title="No design yet" description="Add your own certificate design to start giving certificates. You choose where the name and the other details go." />
  return (
    <div className={styles.stack}>
      {dialog}
      <ActionFeedback error={act.error} success={message} />
      <ul className={styles.designs} aria-label="Certificate designs">
        {[...list].sort((a, b) => Number(b.isActive) - Number(a.isActive)).map((t) => (
          <li key={t.id} className={styles.design} data-used={t.isActive || undefined}>
            <DesignPicture design={t} />
            <div className={styles.designText}>
              <h2 className={styles.designName}>
                {t.name} {t.isActive ? <Badge tone="success">In use</Badge> : null}
              </h2>
              <p className={styles.quiet}>
                {t.isActive ? 'New certificates use this design.' : 'Not in use.'} {t.issued === 0 ? 'None issued to current members' : `${t.issued} issued to current members`}. {KIND_LABEL[t.kind]}, added {formatDate(t.createdAt)}.
              </p>
              <div className={styles.actions}>
                {t.isActive ? null : (
                  <Button size="sm" variant="secondary" needsConnection disabled={act.busy} onClick={() => void act.run(() => templateActions.activate(t.id), `${t.name} is now in use for new certificates.`)}>
                    Use this design<span className="visually-hidden"> {t.name}</span>
                  </Button>
                )}
                <ButtonLink size="sm" variant={t.isActive ? 'secondary' : 'text'} to={`${base}/${t.id}`}>
                  Edit<span className="visually-hidden"> {t.name}</span>
                </ButtonLink>
                {t.isActive ? (
                  <Button size="sm" variant="text" needsConnection disabled={act.busy} onClick={() => void stop(t)}>
                    Stop using it<span className="visually-hidden"> {t.name}</span>
                  </Button>
                ) : null}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <p className={styles.quiet}>One design is in use at a time. Changing it never changes certificates already issued.</p>
    </div>
  )
}

/** The design itself, through a 15-minute link. A browser can't draw a PDF as a picture, so its shape is shown instead. */
function DesignPicture({ design }: { design: CertificateTemplate }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (design.kind === 'pdf') return
    let live = true
    certificateFileUrl('template', design.id).then(
      (r) => live && setUrl(r.url),
      () => live && setUrl(null),
    )
    return () => {
      live = false
    }
  }, [design.id, design.kind])
  return (
    <div className={styles.picture} aria-hidden="true">
      <div className={styles.paper} style={{ aspectRatio: `${design.pageWidth} / ${design.pageHeight}` }}>
        {url ? <img src={url} alt="" onError={() => setUrl(null)} /> : <span>{design.kind === 'pdf' ? 'PDF' : ''}</span>}
      </div>
    </div>
  )
}
