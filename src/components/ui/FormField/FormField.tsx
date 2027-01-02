import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { cx } from '../../../lib/cx'
import { Icon } from '../Icon/Icon'
import styles from './FormField.module.css'

type FieldProps = {
  /** Visible label. Every field must have one (accessibility). */
  label: string
  /** Helper text shown under the field. */
  hint?: ReactNode
  /** Error message. When set, the field is marked invalid for screen readers. */
  error?: string
  /** Adds "(optional)" after the label. */
  optional?: boolean
}

type FieldWrapperProps = FieldProps & {
  id: string
  children: (describedBy: string | undefined) => ReactNode
}

function FieldWrapper({ id, label, hint, error, optional, children }: FieldWrapperProps) {
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
        {optional ? <span className={styles.optional}>(optional)</span> : null}
      </label>
      {children(describedBy)}
      {hint ? (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      ) : null}
    </div>
  )
}

type TextFieldProps = FieldProps & InputHTMLAttributes<HTMLInputElement>

export function TextField({ label, hint, error, optional, id, className, ...rest }: TextFieldProps) {
  const autoId = useId()
  const fieldId = id ?? autoId
  return (
    <FieldWrapper id={fieldId} label={label} hint={hint} error={error} optional={optional}>
      {(describedBy) => (
        <input
          id={fieldId}
          className={cx(styles.control, className)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          {...rest}
        />
      )}
    </FieldWrapper>
  )
}

type PasswordFieldProps = Omit<TextFieldProps, 'type'>

/**
 * A password box with an eye button that shows or hides what was typed. The password is hidden again when
 * the form is sent, so it is not left on screen and browsers do not save it as ordinary typed text.
 */
export function PasswordField({ label, hint, error, optional, id, className, disabled, ...rest }: PasswordFieldProps) {
  const autoId = useId()
  const fieldId = id ?? autoId
  const [shown, setShown] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const form = input.current?.form
    if (!form) return
    const hide = () => setShown(false)
    form.addEventListener('submit', hide)
    return () => form.removeEventListener('submit', hide)
  }, [])

  return (
    <FieldWrapper id={fieldId} label={label} hint={hint} error={error} optional={optional}>
      {(describedBy) => (
        <div className={styles.passwordWrap}>
          <input
            ref={input}
            id={fieldId}
            className={cx(styles.control, styles.password, className)}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            {...rest}
            type={shown ? 'text' : 'password'}
            disabled={disabled}
          />
          <button
            type="button"
            className={styles.passwordToggle}
            aria-label={`${shown ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
            aria-controls={fieldId}
            title={shown ? 'Hide' : 'Show'}
            disabled={disabled}
            onClick={() => setShown((now) => !now)}
          >
            <Icon name={shown ? 'eyeOff' : 'eye'} size={20} />
          </button>
        </div>
      )}
    </FieldWrapper>
  )
}

type TextAreaProps = FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>

export function TextArea({ label, hint, error, optional, id, className, ...rest }: TextAreaProps) {
  const autoId = useId()
  const fieldId = id ?? autoId
  return (
    <FieldWrapper id={fieldId} label={label} hint={hint} error={error} optional={optional}>
      {(describedBy) => (
        <textarea
          id={fieldId}
          className={cx(styles.control, styles.textarea, className)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          {...rest}
        />
      )}
    </FieldWrapper>
  )
}

type SelectProps = FieldProps &
  SelectHTMLAttributes<HTMLSelectElement> & {
    /** Choices with the same `group` stand under it in the browser's own list, after the choices without one. */
    options: Array<{ value: string; label: string; group?: string }>
  }

export function Select({ label, hint, error, optional, id, className, options, ...rest }: SelectProps) {
  const autoId = useId()
  const fieldId = id ?? autoId
  const groups = [...new Set(options.flatMap((option) => option.group ?? []))]
  const choices = (group?: string) =>
    options
      .filter((option) => option.group === group)
      .map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))
  return (
    <FieldWrapper id={fieldId} label={label} hint={hint} error={error} optional={optional}>
      {(describedBy) => (
        <div className={styles.selectWrap}>
          <select
            id={fieldId}
            className={cx(styles.control, styles.select, className)}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            {...rest}
          >
            {choices()}
            {groups.map((group) => (
              <optgroup key={group} label={group}>
                {choices(group)}
              </optgroup>
            ))}
          </select>
          <Icon name="chevronDown" size={18} className={styles.selectIcon} />
        </div>
      )}
    </FieldWrapper>
  )
}
