import assert from 'node:assert/strict'
import { test } from 'node:test'

// The certificate PDF and the public checker write the completion date in UTC. The pages must show the same day,
// wherever the reader is: found on staging, 24 December 2026 (certificate 24 Dec, learner pages 25 Dec).
async function inZone(zone, run) {
  const saved = process.env.TZ
  process.env.TZ = zone
  try {
    await run(await import(`../../src/lib/format-date.ts?zone=${encodeURIComponent(zone)}`))
  } finally {
    if (saved === undefined) delete process.env.TZ
    else process.env.TZ = saved
  }
}

for (const zone of ['Africa/Kigali', 'America/New_York', 'UTC']) {
  test(`a completion date is the certificate's UTC day in ${zone}`, () =>
    inZone(zone, ({ formatCompletionDate }) => {
      assert.equal(formatCompletionDate('2026-12-24T23:19:06Z'), '24 Dec 2026')
      assert.equal(formatCompletionDate('2026-12-25T00:00:00Z'), '25 Dec 2026')
      assert.equal(formatCompletionDate('2026-12-24'), '24 Dec 2026', 'the public checker sends a date alone')
      assert.equal(formatCompletionDate(null), '—')
      assert.equal(formatCompletionDate('bad'), '—')
    }))
}

test('every other date stays in the reader\'s own time zone', () =>
  inZone('Africa/Kigali', ({ formatDate }) => assert.equal(formatDate('2026-12-24T23:19:06Z'), '25 Dec 2026')))

for (const [zone, own] of [['Africa/Kigali', '3 Nov 2026'], ['America/New_York', '2 Nov 2026']]) {
  test(`an enrollment date never falls on another day than a completion seconds later in ${zone}`, () =>
    inZone(zone, ({ formatCompletionDate, formatEnrollmentDate }) => {
      const joined = '2026-11-02T22:26:17Z'
      const finished = '2026-11-02T22:26:54Z'
      assert.equal(formatEnrollmentDate(joined, finished), formatCompletionDate(finished))
      assert.equal(formatEnrollmentDate(joined, null), own, 'until then it is the reader\'s own day')
    }))
}

// A due date is a day, not a moment: found on staging, 30 December 2026 (due 1 January, shown as 2 January further east).
for (const zone of ['Africa/Nairobi', 'Africa/Kigali', 'Pacific/Auckland', 'America/New_York']) {
  test(`a due date is saved and shown as the same day in ${zone}`, () =>
    inZone(zone, ({ dueAtEndOf, formatDueDate, isOverdue }) => {
      assert.equal(dueAtEndOf('2027-01-01'), '2027-01-01T23:59:00.000Z')
      assert.equal(formatDueDate(dueAtEndOf('2027-01-01')), '1 Jan 2027')
      assert.equal(formatDueDate('2027-01-01T21:59:00Z'), '1 Jan 2027', 'as the form saved it in Rwanda before')
      assert.equal(isOverdue(dueAtEndOf('2027-01-01'), false, Date.parse('2027-01-01T23:58:00Z')), false)
      assert.equal(isOverdue(dueAtEndOf('2027-01-01'), false, Date.parse('2027-01-02T00:00:00Z')), true)
      assert.equal(formatDueDate(null), '—')
      assert.equal(dueAtEndOf(''), null, 'no due date chosen')
    }))
}
