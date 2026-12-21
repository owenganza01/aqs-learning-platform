/* Phase 3 (W1): browser-tab titles, "<Page heading> · AQS E-Learning". */
export const SITE_NAME = 'AQS E-Learning'

/** The visible heading text: the first line only (a status badge inside the h1 is left out). */
export function titleFromHeading(text: string | null | undefined): string {
  const first = (text ?? '').split('\n').map((line) => line.trim()).find(Boolean)
  return first ? `${first} · ${SITE_NAME}` : SITE_NAME
}

