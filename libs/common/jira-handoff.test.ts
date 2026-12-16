import assert from 'node:assert/strict'
import test from 'node:test'
import { handoffId, participantId, sameProject } from './jira-handoff'

test('an installed handoff follows the exact pair of issues and assignees', () => {
  const pair = {
    search: 'SR-1',
    adapter: 'SR-2',
    searchId: '100',
    adapterId: '101',
    maya: participantId('api'),
    sam: participantId('client'),
  }
  const identity = handoffId(pair)
  assert.equal(handoffId({ ...pair, ...{ shortcut: 'SR-3' } }), identity)
  for (const key of Object.keys(pair))
    assert.notEqual(handoffId({ ...pair, [key]: 'changed' }), identity)
  assert.ok(sameProject('SR-1', 'SR-2'))
  for (const key of ['BAD-1', 'SR-0', 'SR-1?project=BAD', null])
    assert.equal(sameProject('SR-1', key), false)
})
