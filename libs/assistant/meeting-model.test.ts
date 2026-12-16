import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prepareDiscussionRequest, readDiscussionOrder } from './meeting-model'

import type { AgendaEntry } from './meeting'

const agenda: (AgendaEntry & { owner?: string; notes?: string[] })[] = [
  {
    role: 'maya',
    prompts: [{ from: 'maya', to: 'sam', topic: 'adapter' }],
    facts: ['The staging check is still pending.'],
    questions: ['Can work start with sample data?'],
    owner: 'Private owner name',
    notes: ['Confidential meeting at home.'],
  },
  {
    role: 'sam',
    prompts: [
      { from: 'sam', to: 'maya', topic: 'staging' },
      { from: 'sam', to: 'maya', topic: 'format' },
    ],
    facts: [],
    questions: ['Are the tests done?', 'Is the format stable?'],
  },
]

test('the facilitator sees approved facts and numbered questions without owner metadata', () => {
  const { body, reserve } = prepareDiscussionRequest(agenda)
  const request = JSON.parse(body)
  const input = JSON.parse(request.input)
  assert.equal(request.store, false)
  assert.equal(request.tools, undefined)
  assert.equal(input.questions[2].id, 2)
  assert.equal(input.questions[2].addressedTo, 0)
  assert.equal(input.updates[0].facts[0], agenda[0].facts[0])
  assert.doesNotMatch(request.input, /Private|Confidential|owner|maya|sam"/)
  assert.ok(reserve > 0)
})

test('only a complete permutation of question ids may affect the order', () => {
  const read = (value: unknown, completed = true) =>
    readDiscussionOrder(
      {
        completed,
        id: 'response',
        cost: 50,
        output: [
          {
            type: 'message',
            content: [{ type: 'output_text', text: JSON.stringify(value) }],
          },
        ],
      },
      agenda,
    )
  const guide = { order: [1, 0, 2], clarify: [2], focus: 'blocking' }
  assert.deepEqual(read(guide), guide)
  for (const clarify of [[0, 0], [1, 2, 0], [-1], [4]])
    assert.equal(read({ ...guide, clarify }), undefined)
  assert.equal(read({ ...guide, focus: 'publish' }), undefined)
  for (const order of [
    [2, 1, 1],
    [0, 1],
    [1, 2, 3],
    [1, 2, -1],
    [0, 1, '2'],
    [0, 1, 2.5],
  ]) {
    assert.equal(read({ ...guide, order }), undefined)
  }
  assert.equal(read({ ...guide, extra: 'claim success' }), undefined)
  assert.equal(read(guide, false), undefined)
})
