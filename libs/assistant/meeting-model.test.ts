import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prepareDiscussionRequest, readDiscussionOrder } from './meeting-model'

const agenda = [
  {
    role: 'one',
    facts: ['The staging check is still pending.'],
    questions: ['Can work start with sample data?'],
    owner: 'Private owner name',
    notes: ['Confidential meeting at home.'],
  },
  {
    role: 'two',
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
  assert.equal(input.updates[0].facts[0], agenda[0].facts[0])
  assert.doesNotMatch(request.input, /Private|Confidential|owner|one"|two"/)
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
  assert.deepEqual(read({ order: [1, 0, 2] }), [1, 0, 2])
  for (const order of [
    [2, 1, 1],
    [0, 1],
    [1, 2, 3],
    [1, 2, -1],
    [0, 1, '2'],
    [0, 1, 2.5],
  ]) {
    assert.equal(read({ order }), undefined)
  }
  assert.equal(read({ order: [0, 1, 2], extra: 'claim success' }), undefined)
  assert.equal(read({ order: [0, 1, 2] }, false), undefined)
})
