import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readAddresses } from '../../src/live/invite-addresses.ts'

test('invite addresses: lines, commas, semicolons and spaces all separate them', () => {
  assert.deepEqual(readAddresses('a@example.test\nb@example.test, c@example.test; d@example.test e@example.test'), {
    valid: ['a@example.test', 'b@example.test', 'c@example.test', 'd@example.test', 'e@example.test'],
    invalid: [],
  })
})

test('invite addresses: the same address counts once, whatever its capitals', () => {
  assert.deepEqual(readAddresses('Sam@Example.test\nsam@example.test').valid, ['sam@example.test'])
})

test('invite addresses: names copied from an email program are left out', () => {
  assert.deepEqual(readAddresses('Ada Learner <ada@example.test>, "Sam, Jr" <sam@example.test>'), {
    valid: ['ada@example.test', 'sam@example.test'],
    invalid: [],
  })
})

test('invite addresses: what is not an address is reported, not dropped', () => {
  assert.deepEqual(readAddresses('ada@example.test\nsam@example'), { valid: ['ada@example.test'], invalid: ['sam@example'] })
  assert.deepEqual(readAddresses('  \n '), { valid: [], invalid: [] })
})
