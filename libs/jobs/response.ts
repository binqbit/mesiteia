import { z } from 'zod'
import { textCost } from './budget'

const envelope = z.object({
  id: z.string().min(1).max(256),
  status: z.string(),
  output: z.array(z.object({ type: z.string() }).passthrough()),
  usage: z.object({
    input_tokens: z.int().nonnegative(),
    output_tokens: z.int().nonnegative(),
    input_tokens_details: z
      .object({ cached_tokens: z.int().nonnegative() })
      .optional(),
  }),
})

// Only a confirmed rejection releases a hold without a usage receipt.
export class WorkerRefusal extends Error {}

export const searchFee = 10000 // microdollars per web_search invocation

export async function requestWorkerResponse(
  key: string,
  body: string,
  transport: typeof fetch = fetch,
) {
  const response = await transport('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json',
    },
    redirect: 'error',
    body,
    signal: AbortSignal.timeout(20000),
  })
  if ([400, 401, 403, 404, 413, 422, 429].includes(response.status))
    throw new WorkerRefusal('OpenAI declined this request.')
  if (!response.ok) throw Error('Unconfirmed worker response.')
  const { id, status, output, usage } = envelope.parse(await response.json())
  const searches = output.filter(
    (item) => item.type === 'web_search_call',
  ).length
  const cost =
    searches * searchFee +
    textCost(
      usage.input_tokens,
      usage.output_tokens,
      Math.min(
        usage.input_tokens,
        usage.input_tokens_details?.cached_tokens ?? 0,
      ),
    )
  return { id, completed: status === 'completed', output, cost }
}

export type WorkerResponse = Awaited<ReturnType<typeof requestWorkerResponse>>
