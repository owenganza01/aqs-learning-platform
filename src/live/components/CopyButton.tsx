import { useState, type ComponentProps } from 'react'
import { Button } from '../../components/ui'

/** Copies a piece of text and says so on the button itself, for sighted people and screen readers alike. */
export function CopyButton({ text, children, ...rest }: { text: string } & ComponentProps<typeof Button>) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  return (
    <>
      <Button
        {...rest}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text)
            setState('copied')
          } catch {
            setState('failed')
          }
          window.setTimeout(() => setState('idle'), 4000)
        }}
      >
        {state === 'copied' ? 'Copied' : state === 'failed' ? "Couldn't copy" : children}
      </Button>
      <span className="visually-hidden" role="status">
        {state === 'copied' ? 'Copied.' : state === 'failed' ? "Couldn't copy. Select the text and copy it yourself." : ''}
      </span>
    </>
  )
}
