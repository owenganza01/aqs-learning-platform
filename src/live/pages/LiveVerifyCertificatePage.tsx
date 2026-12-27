import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { PublicLayout } from '../../components/layout/PublicLayout'
import { publicHeaderNav } from '../../lib/public-navigation'
import { Button, Icon, TextField } from '../../components/ui'
import { toAppError, type AppError } from '../api'
import { ActionFeedback } from '../components/States'
import { verifyCertificate, type Verification } from '../data/certificates'
import { formatCompletionDate } from '../learner-model'
import styles from './VerifyCertificate.module.css'

/*
 * Public certificate check at /verify-certificate (0026, A11; Figma page 12, M4). Anyone with a certificate ID
 * can confirm it was issued. The answer is deliberately minimal: name, course, organization and completion date
 * (certificate-verify; nothing else is ever returned). A link with ?code= (from the certificate's page) is
 * checked at once.
 */
export default function LiveVerifyCertificatePage() {
  const [params] = useSearchParams()
  const [linked] = useState(() => (params.get('code') ?? '').trim())
  const [code, setCode] = useState(linked)
  const [result, setResult] = useState<Verification | null>(null)
  const [error, setError] = useState<AppError | null>(null)
  const [busy, setBusy] = useState(linked !== '')

  useEffect(() => {
    if (!linked) return
    let current = true
    verifyCertificate(linked)
      .then((answer) => current && setResult(answer), (caught: unknown) => current && setError(toAppError(caught)))
      .finally(() => current && setBusy(false))
    return () => {
      current = false
    }
  }, [linked])

  const check = async () => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      setResult(await verifyCertificate(code.trim()))
    } catch (caught) {
      setError(toAppError(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <PublicLayout navItems={publicHeaderNav()}>
      <div className={styles.page}>
        <div className={styles.ask}>
          <div>
            <h1 className={styles.title}>Check a certificate</h1>
            <p className={styles.lead}>Enter the ID printed on the certificate to see whether AQS issued it.</p>
          </div>
          <form
            className={styles.form}
            onSubmit={(event) => {
              event.preventDefault()
              void check()
            }}
          >
            <TextField
              label="Certificate ID"
              value={code}
              maxLength={64}
              readOnly={busy}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              hint="16 letters and numbers, for example K7QM-3XPA-9RTD-W2HF. Dashes and capitals don't matter."
              onChange={(e) => {
                setCode(e.target.value)
                // The answer belongs to the ID that was checked, never to the one being typed.
                setResult(null)
              }}
            />
            <div>
              <Button type="submit" loading={busy} disabled={code.trim() === ''}>
                Check certificate
              </Button>
            </div>
            <ActionFeedback error={error} />
          </form>
        </div>

        <div role="status" aria-atomic="true">
          {result?.valid ? (
            <section className={`${styles.answer} ${styles.valid}`} aria-labelledby="answer-heading">
              <div className={styles.answerHead}>
                <span className={styles.mark} aria-hidden="true">
                  <Icon name="check" size={24} />
                </span>
                <h2 id="answer-heading">This certificate is valid</h2>
              </div>
              <dl className={styles.facts}>
                <div>
                  <dt>Awarded to</dt>
                  {/* 0038 (OD-12): the holder's account was deactivated, so the name is no longer shown. */}
                  <dd>{result.participantName ?? 'Name withheld (this account has been closed)'}</dd>
                </div>
                <div>
                  <dt>Course</dt>
                  <dd>{result.courseTitle}</dd>
                </div>
                <div>
                  <dt>Issued by</dt>
                  <dd>{result.organizationName}</dd>
                </div>
                <div>
                  <dt>Completed</dt>
                  <dd>{formatCompletionDate(result.completedOn)}</dd>
                </div>
              </dl>
              <p>Compare these details with the certificate you were given. If they differ, it may have been changed.</p>
            </section>
          ) : result ? (
            <section className={`${styles.answer} ${styles.unknown}`} aria-labelledby="answer-heading">
              <div className={styles.answerHead}>
                <span className={styles.mark} aria-hidden="true">
                  <Icon name="alert" size={24} />
                </span>
                <h2 id="answer-heading">We could not find a valid certificate with this ID</h2>
              </div>
              <p>Check the ID and try again:</p>
              <ul>
                <li>It has 16 letters and numbers.</li>
                <li>It never contains the letters I and O, or the numbers 0 and 1.</li>
                <li>If it still isn't found, ask the person to send you the link from their certificate's page.</li>
              </ul>
            </section>
          ) : (
            <section className={styles.answer} aria-labelledby="answer-heading">
              <h2 id="answer-heading">What a check shows</h2>
              <ul>
                <li>Who the certificate was awarded to</li>
                <li>The course, and who issued it</li>
                <li>The day the course was completed</li>
              </ul>
              <p>Nothing else about the person is shown.</p>
            </section>
          )}
        </div>
      </div>
    </PublicLayout>
  )
}
