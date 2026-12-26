import { useId } from 'react'
import { cx } from '../../../lib/cx'
import { Icon, type IconName } from '../Icon/Icon'
import styles from './ChoiceCards.module.css'

export type Choice<Value extends string> = {
  value: Value
  label: string
  /** What choosing it means, in one sentence. */
  text?: string
  icon?: IconName
}

type Shared<Value extends string> = {
  /** The question, as the group's name. */
  legend: string
  hideLegend?: boolean
  options: Array<Choice<Value>>
  /** Switches the whole group off, for example while it is being saved. */
  disabled?: boolean
  /** Start on the first choice when a dialog opens. */
  autoFocus?: boolean
  /** A group that can be moved to with a link or after an error. */
  id?: string
  className?: string
}

type One<Value extends string> = Shared<Value> & { multiple?: false; value: Value | null; onChange: (value: Value) => void }
type Many<Value extends string> = Shared<Value> & { multiple: true; value: Value[]; onChange: (value: Value[]) => void }

/**
 * A few choices that need a sentence each, as cards: one of them (radio buttons) or several (checkboxes).
 * The whole card can be pressed; the keyboard works as with any radio buttons or checkboxes.
 */
export function ChoiceCards<Value extends string>(props: One<Value> | Many<Value>) {
  const { legend, hideLegend, options, disabled, autoFocus, id, className } = props
  const name = useId()
  const isOn = (value: Value) => (props.multiple ? props.value.includes(value) : props.value === value)
  const change = (value: Value) => {
    if (!props.multiple) props.onChange(value)
    // In the order of the options, whichever was pressed first.
    else props.onChange(options.map((o) => o.value).filter((v) => (v === value ? !isOn(value) : isOn(v))))
  }
  return (
    <fieldset id={id} tabIndex={id ? -1 : undefined} className={cx(styles.group, className)} disabled={disabled}>
      <legend className={hideLegend ? 'visually-hidden' : styles.legend}>{legend}</legend>
      {options.map((option, index) => (
        <label key={option.value} className={styles.choice}>
          <input
            type={props.multiple ? 'checkbox' : 'radio'}
            name={name}
            value={option.value}
            checked={isOn(option.value)}
            autoFocus={autoFocus && index === 0}
            onChange={() => change(option.value)}
          />
          {option.icon ? <Icon name={option.icon} size={20} /> : null}
          <span>
            <strong>{option.label}</strong>
            {option.text ? <span className={styles.text}>{option.text}</span> : null}
          </span>
        </label>
      ))}
    </fieldset>
  )
}
