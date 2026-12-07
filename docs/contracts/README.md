# Backend–frontend contract notes

One note per plan prompt part, named `<prompt>-<n>-<topic>.md` (for example `p13-1-departments.md`).
Owen writes each note; Franco agrees it in a review comment before building on it (agreement A-13).
Start from `TEMPLATE.md`.

## Rules

1. No frontend work merges against a database function, table column or Edge Function that is not in an
   agreed contract note.
2. A contract is met only when real backend behaviour has been checked against it: a pgTAP contract check
   of each function's signature and result columns, plus tests for allowed and refused callers,
   cross-organisation refusal, validation and error codes, and edge cases. Mocked browser tests never
   prove backend behaviour.
3. The generated database types file is the single type source. The frontend data layer and the
   `e2e-live` mocks are typed from it, so a changed result shape breaks the build, not the screen.
4. After a note is agreed, any change updates the note with the date and the reason, and Owen tells
   Franco the same day. No silent changes.
5. The migration number a note needs is reserved in the note. Only Owen writes migrations.

## Error contract (applies to every note)

Database errors reach the frontend as one of these kinds (`src/live/api.ts`): `forbidden` (42501),
`invalid` (22023, 23514, 22P02), `rule` (P0001), `not-found` (PGRST116), `network`, `unavailable`,
`unknown`. Messages that start with `AQS: ` are written for people and may be shown as they are. A
refusal never reveals whether another organisation's record exists.
