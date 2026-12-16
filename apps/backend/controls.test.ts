import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { CallControls } from './ai/controls'
import { parseControlRead } from './validation'

test('only the correct caller can replay an ordered set of in-call controls', () => {
  const id = randomUUID()
  const controls = new CallControls()
  controls.open('alder', 'maya', id)
  assert.deepEqual(controls.enqueue(id, 'quieter'), { requested: true })
  assert.ok(controls.enqueue(id, 'set', 101).error)
  assert.deepEqual(controls.enqueue(id, 'set', 43), { requested: true })
  assert.deepEqual(controls.read('birch', 'maya', id, 0), [])
  assert.deepEqual(controls.read('alder', 'sam', id, 0), [])
  assert.deepEqual(controls.read('alder', 'maya', id, 1), [
    { seq: 2, action: 'set', percent: 43 },
  ])
  assert.equal(controls.read('alder', 'maya', id, 0).length, 2)
  assert.throws(() => parseControlRead({ id, after: -1 }))
  assert.throws(() => parseControlRead({ id, after: 0, role: 'sam' }))
  controls.close(id)
  assert.deepEqual(controls.read('alder', 'maya', id, 0), [])
})
