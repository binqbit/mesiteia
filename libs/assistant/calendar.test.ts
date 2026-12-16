import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localDay, nextMorning, range, shift } from './calendar'

test('the week and month use local dates, even across a new year and leap day', () => {
  assert.equal(
    localDay(Date.parse('2026-12-31T22:01Z'), 'Europe/Kyiv'),
    '2027-01-01',
  )
  assert.deepEqual(range('2027-01-01', 'week'), {
    start: '2026-12-28',
    end: '2027-01-03',
  })
  assert.equal(shift('2024-03-01', -1), '2024-02-29')
  assert.deepEqual(range('2024-02-10', 'month'), {
    start: '2024-02-01',
    end: '2024-02-29',
  })
})
test('local 09:00 stays on the wall clock through both daylight saving changes', () => {
  const slot = (iso: string) =>
    new Date(nextMorning(Date.parse(iso), 'America/New_York')).toISOString()
  assert.equal(slot('2026-03-07T14:00Z'), '2026-03-08T13:00:00.000Z')
  assert.equal(slot('2026-11-01T00:01Z'), '2026-11-01T14:00:00.000Z')
})
