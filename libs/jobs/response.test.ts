import { test } from 'node:test'
import assert from 'node:assert/strict'
import { requestWorkerResponse, WorkerRefusal } from './response'

test('worker receipts account for cached inputs and tools even when output is incomplete', async () => {
  const request = await requestWorkerResponse(
    'fixture',
    '{}',
    async (url, options) => {
      assert.equal(url, 'https://api.openai.com/v1/responses')
      assert.equal(options?.redirect, 'error')
      assert.equal(options?.method, 'POST')
      return Response.json({
        id: 'response1',
        status: 'incomplete',
        output: [{ type: 'web_search_call' }],
        usage: {
          input_tokens: 2000,
          input_tokens_details: { cached_tokens: 1000 },
          output_tokens: 100,
        },
      })
    },
  )
  assert.equal(request.cost, 11275)
  assert.equal(request.completed, false)
})

test('only confirmed refusals permit releasing a worker hold without usage', async () => {
  for (const status of [400, 429, 500, 502, 200]) {
    let sends = 0
    await assert.rejects(
      requestWorkerResponse('fixture', '{}', async () => {
        sends++
        return Response.json({ untrusted: 'private error' }, { status })
      }),
      (e) => e instanceof WorkerRefusal === [400, 429].includes(status),
    )
    assert.equal(sends, 1)
  }
})
