import { Icon, PasswordField } from '../../components/ui'
import { cx } from '../../lib/cx'
import { passwordRules } from '../../lib/auth-validation'
import styles from './AuthOptions.module.css'

/*
 * A new password, asked for once: the eye button lets the person read what they typed, and the rules under
 * the box are ticked as they are met (docs/redesign/learner-and-sign-in.md).
 */
export function NewPasswordField({
  label,
  value,
  onChange,
  error,
  autoFocus,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
  autoFocus?: boolean
}) {
  return (
    <PasswordField
      autoFocus={autoFocus}
      label={label}
      name="new-password"
      autoComplete="new-password"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      error={error}
      hint={
        <span className={styles.rules}>
          {passwordRules(value).map((rule) => (
            <span key={rule.label} className={cx(styles.rule, rule.met && styles.ruleMet)}>
              {rule.met ? <Icon name="check" size={16} strokeWidth={2.5} /> : <span className={styles.dot} aria-hidden="true" />}
              <span aria-hidden="true">{rule.label}</span>
              <span className="visually-hidden">{`${rule.label}${rule.met ? ', done.' : '.'}`}</span>
            </span>
          ))}
        </span>
      }
    />
  )
}
