import { useEffect, useRef, useState, type ComponentProps, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { useLocation } from 'react-router'
import { PageTrail } from '../../../../components/layout/PageTrail'
import { Badge, Banner, Button, Select, Tabs, TextField } from '../../../../components/ui'
import {
  clampPlacement,
  DATE_LOCALES,
  FIELD_LABEL,
  FONTS,
  nudge,
  PAGE_SIZES,
  pageSizeValue,
  placementsError,
  pointToFraction,
  REQUIRED_FIELDS,
  SAMPLE,
  sampleDate,
  type CertificateFieldKey,
  type Placement,
  type Placements,
} from '../../../certificate-model'
import { AppError } from '../../../api'
import { SaveArea } from '../../../components/SaveBar/SaveBar'
import { useSaveable } from '../../../components/SaveBar/save-context'
import { ActionFeedback, LoadingBlock } from '../../../components/States'
import { certificateFileUrl, previewTemplate, templateActions, type CertificateTemplate } from '../../../data/certificates'
import { useDraft } from '../../../useDraft'
import { useAction } from '../../../useResource'
import styles from './Certificates.module.css'

/*
 * One certificate design (0026, A11; Figma page 12, K7). The page itself is in the middle: each detail is a box with
 * sample text, moved by dragging or with the arrow keys (Shift for bigger steps). Beside it, the list of details
 * and the settings of the chosen one; every position can also be typed (the alternative to dragging, WCAG 2.5.7).
 * "Finished example" is the real result, drawn on the server by the code that makes the certificates. For a PDF
 * design it is also where the artwork shows: a browser can't draw a PDF page behind the boxes.
 */
const ALIGN_OPTIONS = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Center' },
  { value: 'right', label: 'Right' },
]

const pct = (n: number) => Math.round(n * 1000) / 10

function boxStyle(p: Placement, pageWidth: number): CSSProperties {
  const left = p.align === 'center' ? p.x - p.max_width / 2 : p.align === 'right' ? p.x - p.max_width : p.x
  return {
    left: `${left * 100}%`,
    top: `${p.y * 100}%`,
    width: `${p.max_width * 100}%`,
    textAlign: p.align,
    color: p.color,
    fontSize: `${(p.size / pageWidth) * 100}cqw`,
    fontWeight: p.font.endsWith('bold') ? 700 : 400,
    fontFamily: p.font.startsWith('serif') ? 'Times New Roman, Times, serif' : 'Helvetica, Arial, sans-serif',
  }
}

export function DesignEditor({ design, org, onSaved }: { design: CertificateTemplate; org: { slug: string; name: string }; onSaved: () => void }) {
  const added = (useLocation().state as { added?: boolean } | null)?.added === true
  return (
    <div className={styles.workspace}>
      <SaveArea onSaved={onSaved} className={styles.saveArea}>
        <Editor design={design} org={org} added={added} />
      </SaveArea>
    </div>
  )
}

/**
 * A number with limits. While it is typed, the field shows it as typed and passes on only what is allowed (the "2" of
 * "24" is not a size); the limit applies when the field is left or saved with the keyboard (issue 46).
 */
function NumberField({ value, min, max, onValue, ...rest }: { value: number; min: number; max: number; onValue: (value: number) => void } & Omit<ComponentProps<typeof TextField>, 'value' | 'min' | 'max'>) {
  const [typed, setTyped] = useState<string | null>(null)
  const settle = () => {
    if (typed) onValue(Number(typed))
    setTyped(null)
  }
  return (
    <TextField
      {...rest}
      type="number"
      min={min}
      max={max}
      value={typed ?? value}
      onChange={(e) => {
        setTyped(e.target.value)
        const next = Number(e.target.value)
        if (e.target.value !== '' && next >= min && next <= max) onValue(next)
      }}
      onBlur={settle}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's')) settle()
      }}
    />
  )
}

function Editor({ design, org, added }: { design: CertificateTemplate; org: { slug: string; name: string }; added: boolean }) {
  const pdf = design.kind === 'pdf'
  const { draft, dirty, edit, discard, markSaved } = useDraft({
    name: design.name,
    placements: design.placements,
    dateLocale: design.dateLocale,
    pageSize: pageSizeValue(design.pageWidth, design.pageHeight),
  })
  const { placements, dateLocale } = draft
  const [selected, setSelected] = useState<CertificateFieldKey>('participant_name')
  const [view, setView] = useState<'place' | 'example'>('place')

  const page = PAGE_SIZES.find((p) => p.value === draft.pageSize) ?? PAGE_SIZES[0]
  const pageWidth = pdf ? design.pageWidth : page.width
  const pageHeight = pdf ? design.pageHeight : page.height
  const problem = draft.name.trim() === '' ? 'Give this design a name.' : placementsError(placements)

  useSaveable({
    label: 'Save design',
    done: 'Design saved.',
    dirty,
    problem,
    save: async () => {
      const values = { ...draft, name: draft.name.trim() }
      await templateActions.save({ id: design.id, name: values.name, placements: values.placements, dateLocale: values.dateLocale, pageWidth, pageHeight })
      edit(values)
      markSaved(values)
    },
    discard,
  })

  // The organization's own name and the date in the chosen format; no invented person (W38, W39).
  const sample = { ...SAMPLE, organization_name: org.name || SAMPLE.organization_name, completion_date: sampleDate(dateLocale) }
  const keys: CertificateFieldKey[] = [...REQUIRED_FIELDS, ...(placements.signatory ? (['signatory'] as const) : [])]
  const chosen: CertificateFieldKey = keys.includes(selected) ? selected : 'participant_name'
  const placementOf = (key: CertificateFieldKey) => (key === 'signatory' ? placements.signatory : placements[key]) as Placement
  const current = placementOf(chosen)

  const update = (key: CertificateFieldKey, patch: Partial<Placement> & { text?: string }) => {
    if (key === 'signatory') {
      if (placements.signatory) edit({ placements: { ...placements, signatory: { ...clampPlacement({ ...placements.signatory, ...patch }), text: patch.text ?? placements.signatory.text } } })
      return
    }
    edit({ placements: { ...placements, [key]: clampPlacement({ ...placements[key], ...patch }) } })
  }

  return (
    <>
      <header className={styles.top}>
        <PageTrail trail={[{ label: 'Certificates', to: `/o/${org.slug}/manage/certificates?tab=designs` }, { label: design.name }]} />
        <h1 className={styles.title}>
          {design.name} {design.isActive ? <Badge tone="success">In use</Badge> : <Badge>Not in use</Badge>}
        </h1>
        {added ? <Banner tone="success">Your design is added. Put each detail in its place, save, then go back to Certificates and choose Use this design.</Banner> : null}
      </header>
      <div className={styles.work}>
        <div className={styles.stage}>
          <Tabs
            label="Certificate"
            variant="pill"
            value={view}
            onChange={(id) => setView(id as 'place' | 'example')}
            items={[
              {
                id: 'place',
                label: 'Place the details',
                content: (
                  <PlacePage
                    design={design}
                    ratio={`${pageWidth} / ${pageHeight}`}
                    pageWidth={pageWidth}
                    keys={keys}
                    selected={chosen}
                    placementOf={placementOf}
                    textOf={(key) => (key === 'signatory' ? placements.signatory?.text || SAMPLE.signatory : sample[key])}
                    onSelect={setSelected}
                    onMove={(key, x, y) => update(key, { x, y })}
                  />
                ),
              },
              { id: 'example', label: 'Finished example', content: view === 'example' ? <Example key={JSON.stringify([placements, dateLocale])} id={design.id} placements={placements} dateLocale={dateLocale} orgName={org.name} problem={placementsError(placements)} /> : null },
            ]}
          />
        </div>

        <aside className={styles.side} aria-label="Design settings">
          <section aria-labelledby="details-heading" className={styles.sideSection}>
            <h2 id="details-heading" className={styles.sideTitle}>
              Details on the certificate
            </h2>
            <ul className={styles.details}>
              {keys.map((key) => (
                <li key={key}>
                  <button type="button" className={styles.detail} aria-pressed={chosen === key} onClick={() => setSelected(key)}>
                    {FIELD_LABEL[key]}
                  </button>
                </li>
              ))}
            </ul>
            {placements.signatory ? null : (
              <div>
                <Button
                  variant="text"
                  size="sm"
                  iconStart="plus"
                  onClick={() => {
                    edit({ placements: { ...placements, signatory: { ...placements.organization_name, y: 0.88, size: 12, text: '' } } })
                    setSelected('signatory')
                  }}
                >
                  Add a signatory line
                </Button>
              </div>
            )}
          </section>

          <section aria-labelledby="chosen-heading" className={styles.sideSection}>
            <h2 id="chosen-heading" className={styles.sideTitle}>
              {FIELD_LABEL[chosen]}
            </h2>
            {chosen === 'signatory' && placements.signatory ? (
              <TextField id="signatory-text" label="Signatory line" hint="For example: Name, Head of Training" value={placements.signatory.text} maxLength={120} onChange={(e) => update('signatory', { text: e.target.value })} />
            ) : null}
            <div className={styles.pair}>
              <NumberField key={`${chosen}-size`} id="detail-size" label="Text size (pt)" min={6} max={96} step={1} value={current.size} onValue={(size) => update(chosen, { size })} />
              <Select id="detail-font" label="Font" value={current.font} onChange={(e) => update(chosen, { font: e.target.value as Placement['font'] })} options={FONTS} />
              <Select id="detail-align" label="Alignment" value={current.align} onChange={(e) => update(chosen, { align: e.target.value as Placement['align'] })} options={ALIGN_OPTIONS} />
              <label className={styles.color}>
                Color
                <input type="color" value={current.color} onChange={(e) => update(chosen, { color: e.target.value })} />
              </label>
            </div>
            <details className={styles.exact}>
              <summary>Exact position and width</summary>
              <div className={styles.pair}>
                <NumberField key={`${chosen}-x`} id="detail-x" label="Across (%)" min={0} max={100} step={0.5} value={pct(current.x)} onValue={(n) => update(chosen, { x: n / 100 })} />
                <NumberField key={`${chosen}-y`} id="detail-y" label="Down (%)" min={0} max={100} step={0.5} value={pct(current.y)} onValue={(n) => update(chosen, { y: n / 100 })} />
                <NumberField key={`${chosen}-max_width`} id="detail-width" label="Maximum width (%)" min={5} max={100} step={1} value={pct(current.max_width)} onValue={(n) => update(chosen, { max_width: n / 100 })} />
              </div>
              <p className={styles.quiet}>Long text shrinks to fit the maximum width, then ends with “…”.</p>
            </details>
            {chosen === 'signatory' ? (
              <div>
                <Button
                  variant="text"
                  size="sm"
                  onClick={() => {
                    const rest = { ...placements }
                    delete rest.signatory
                    edit({ placements: rest })
                    setSelected('participant_name')
                  }}
                >
                  Remove the signatory line
                </Button>
              </div>
            ) : null}
          </section>

          <section aria-labelledby="whole-heading" className={styles.sideSection}>
            <h2 id="whole-heading" className={styles.sideTitle}>
              The whole design
            </h2>
            <TextField id="design-name-edit" label="Name of this design" value={draft.name} maxLength={120} error={draft.name.trim() === '' ? 'Give this design a name.' : undefined} onChange={(e) => edit({ name: e.target.value })} />
            <Select id="design-date" label="Date format" value={dateLocale} onChange={(e) => edit({ dateLocale: e.target.value })} options={DATE_LOCALES} />
            {pdf ? (
              <p className={styles.quiet}>
                Page size: from your PDF ({Math.round(design.pageWidth)} × {Math.round(design.pageHeight)} points).
              </p>
            ) : (
              <Select id="design-size" label="Page size" value={draft.pageSize} onChange={(e) => edit({ pageSize: e.target.value as typeof draft.pageSize })} options={PAGE_SIZES.map((p) => ({ value: p.value, label: p.label }))} />
            )}
          </section>
        </aside>
      </div>
    </>
  )
}

type PlaceProps = {
  design: CertificateTemplate
  ratio: string
  pageWidth: number
  keys: CertificateFieldKey[]
  selected: CertificateFieldKey
  placementOf: (key: CertificateFieldKey) => Placement
  textOf: (key: CertificateFieldKey) => string
  onSelect: (key: CertificateFieldKey) => void
  onMove: (key: CertificateFieldKey, x: number, y: number) => void
}

function PlacePage({ design, ratio, pageWidth, keys, selected, placementOf, textOf, onSelect, onMove }: PlaceProps) {
  const [background, setBackground] = useState<string | null>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const drag = useRef<{ key: CertificateFieldKey; dx: number; dy: number } | null>(null)

  useEffect(() => {
    if (design.kind === 'pdf') return
    let live = true
    certificateFileUrl('template', design.id).then(
      (r) => live && setBackground(r.url),
      () => live && setBackground(null),
    )
    return () => {
      live = false
    }
  }, [design.id, design.kind])

  const at = (event: ReactPointerEvent) => {
    const box = sheet.current?.getBoundingClientRect()
    return box ? pointToFraction(event.clientX, event.clientY, box) : null
  }

  return (
    <div className={styles.stack}>
      <div ref={sheet} className={styles.sheet} style={{ aspectRatio: ratio, backgroundImage: background ? `url("${background}")` : undefined }} role="group" aria-label="Certificate page with the details on it">
        {keys.map((key) => {
          const p = placementOf(key)
          return (
            <button
              key={key}
              type="button"
              className={styles.box}
              style={boxStyle(p, pageWidth)}
              aria-pressed={selected === key}
              aria-label={`${FIELD_LABEL[key]}: ${pct(p.x)}% across, ${pct(p.y)}% down. Arrow keys move it.`}
              onClick={() => onSelect(key)}
              onKeyDown={(event) => {
                const moved = nudge(p, event.key, event.shiftKey)
                if (!moved) return
                event.preventDefault()
                onSelect(key)
                onMove(key, moved.x, moved.y)
              }}
              onPointerDown={(event) => {
                const point = at(event)
                if (!point) return
                drag.current = { key, dx: point.x - p.x, dy: point.y - p.y }
                onSelect(key)
                event.currentTarget.setPointerCapture(event.pointerId)
              }}
              onPointerMove={(event) => {
                const point = at(event)
                if (drag.current && point) onMove(drag.current.key, point.x - drag.current.dx, point.y - drag.current.dy)
              }}
              onPointerUp={() => {
                drag.current = null
              }}
              onPointerCancel={() => {
                drag.current = null
              }}
            >
              <span className={styles.boxText}>{textOf(key)}</span>
            </button>
          )
        })}
      </div>
      <p className={styles.quiet}>
        Drag a detail, or choose it and use the arrow keys. {design.kind === 'pdf' ? 'The artwork of a PDF design can’t be shown here: see it under Finished example.' : ''}
      </p>
    </div>
  )
}

/** Drawn on the server from what is on screen now, saved or not. */
function Example({ id, placements, dateLocale, orgName, problem }: { id: string; placements: Placements; dateLocale: string; orgName: string; problem: string | null }) {
  const [url, setUrl] = useState<string | null>(null)
  const draw = useAction(async () => {
    if (problem) throw new AppError('invalid', problem)
    const blob = await previewTemplate(id, placements, dateLocale, orgName)
    setUrl(URL.createObjectURL(blob))
  })
  const { run } = draw
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void run()
  }, [run])
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url)
    },
    [url],
  )
  if (draw.error) {
    return (
      <div className={styles.stack}>
        <ActionFeedback error={draw.error} />
        <div>
          <Button variant="secondary" size="sm" loading={draw.busy} onClick={() => void run()}>
            Try again
          </Button>
        </div>
      </div>
    )
  }
  if (!url) return <LoadingBlock label="Drawing the example" rows={2} />
  return (
    <div className={styles.stack}>
      <iframe className={styles.example} src={url} title="Finished certificate with sample details" />
      <a href={url} download="certificate-example.pdf">
        Download this example (PDF)
      </a>
    </div>
  )
}
