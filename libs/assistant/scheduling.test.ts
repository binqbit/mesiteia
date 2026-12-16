import assert from 'node:assert/strict'
import test from 'node:test'
import { observe, ownerZone, roster, shouldMeet } from './scheduling'
import { newSpace, nextStandup } from './standup'

const hour = 3600000
const noon = Date.parse('2026-12-16T12:00:00Z')
function activeSpace() {
  const s = newSpace(noon, 'TEST')
  s.timeZone = 'UTC'
  observe(s, 'maya', noon, 'payer', 'activity')
  return s
}

test('the first standup waits for a full day and seeks shared quiet hours in local time', () => {
  const s = newSpace(noon, 'TEST')
  s.timeZone = 'UTC'
  observe(s, 'maya', noon, 'payer', 'zone', 'UTC')
  assert.equal(s.nextRun, undefined)
  observe(s, 'maya', noon, 'payer', 'activity')
  assert.equal(s.nextRun, Date.parse('2026-12-17T23:00Z'))
  observe(s, 'sam', noon + hour, 'second', 'zone', 'America/New_York')
  assert.equal(ownerZone(s, 'sam'), 'America/New_York')
  assert.equal(s.nextRun, Date.parse('2026-12-18T04:00Z'))
  assert.equal(shouldMeet(s, s.nextRun! - 1), false)
  assert.equal(shouldMeet(s, s.nextRun!), true)
  assert.equal(s.nextRun, Date.parse('2026-12-19T04:00Z'))
})

test('observed late work shifts the quiet slot and recent activity postpones a handoff', () => {
  const s = activeSpace()
  const first = s.nextRun!
  observe(s, 'sam', first - 60000, 'second', 'activity')
  observe(s, 'maya', first, 'payer', 'activity')
  assert.equal(shouldMeet(s, first), false)
  // The half-hour slot is still in the hour Maya normally works.
  assert.equal(s.nextRun, first + hour)
  assert.equal(shouldMeet(s, first + hour), true)
  assert.equal(shouldMeet(s, first + hour), false)
  assert.equal(s.nextRun, first + 25 * hour)
})

test('repeated interactions, schedule settings and zone changes never postpone the standup indefinitely', () => {
  const s = activeSpace()
  const latest = s.activity!.latest!
  let attempts = 0
  while (s.nextRun! <= latest) {
    const due = s.nextRun!
    assert.ok(++attempts < 40)
    observe(
      s,
      'maya',
      due - 1,
      'payer',
      'zone',
      attempts % 2 ? 'Asia/Tokyo' : 'UTC',
    )
    observe(s, 'sam', due - 1, 'second', 'schedule')
    assert.equal(s.activity!.latest, latest)
    assert.ok(s.nextRun! <= latest)
    const revised = s.nextRun!
    observe(s, 'maya', revised, 'payer', 'activity')
    observe(s, 'sam', revised, 'second', 'schedule')
    assert.equal(s.nextRun, revised)
    const ran = shouldMeet(s, revised)
    if (ran) break
    assert.ok(s.nextRun! > revised)
  }
  assert.equal(s.activity!.lastRun, latest)
  assert.ok(s.nextRun! >= latest + 20 * hour)
  assert.ok(s.nextRun! <= latest + 28 * hour)
  assert.equal(shouldMeet(s, latest), false)
})

test('one teammate opting out stops automatic meetings until everyone participates again', () => {
  const s = activeSpace()
  const due = s.nextRun!
  roster(s, { maya: 'Maya', sam: 'Sam', 'member-1': 'Jo' })
  s.scheduled['member-1'] = false
  observe(s, 'member-1', noon + 100, 'third', 'schedule')
  assert.equal(s.nextRun, undefined)
  observe(s, 'sam', due, 'second', 'activity')
  assert.equal(shouldMeet(s, due), false)
  assert.equal(s.nextRun, undefined)
  const resumed = due + 72 * hour
  s.scheduled['member-1'] = true
  observe(s, 'member-1', resumed, 'third', 'schedule')
  assert.ok(s.nextRun! > resumed)
  assert.ok(s.activity!.latest! >= s.nextRun!)
  assert.equal(shouldMeet(s, s.nextRun!), true)
})

test('spring and autumn clock changes preserve evening meetings and local morning reminders', () => {
  const zone = 'America/New_York'
  for (const [start, evening, reminder] of [
    ['2026-03-07T14:00Z', '2026-03-09T03:00Z', '2026-03-08T13:00Z'],
    ['2026-10-31T13:00Z', '2026-11-02T04:00Z', '2026-11-01T14:00Z'],
  ]) {
    const at = Date.parse(start)
    const s = newSpace(at, 'TEST')
    s.timeZone = zone
    observe(s, 'sam', at, 'second', 'activity')
    assert.equal(s.nextRun, Date.parse(evening))
    assert.equal(nextStandup(at, zone), Date.parse(reminder))
  }
})
