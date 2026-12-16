import { z } from 'zod'
import type { ProviderEvent } from './openai'
import { contextItem } from './dialogue'

type Usage = Record<string, unknown>
export interface TurnHandlers {
  onTool(
    owner: string,
    name: 'note' | 'recall',
    args: { text?: string },
    operationId: string,
  ): Promise<unknown>
  onUsage(
    owner: string,
    id: string,
    responseId: string,
    usage: Usage,
  ): Promise<boolean | 'low'>
}
const functionItem = z.object({
  type: z.literal('function_call'),
  status: z.literal('completed'),
  name: z.enum(['note', 'recall']),
  call_id: z.string().min(1).max(150),
  arguments: z.string().max(3000),
})
const note = z.strictObject({ text: z.string().trim().min(1).max(500) })
const recall = z.strictObject({})
const result = z.object({
  id: z.string().min(1).max(150),
  status: z.string(),
  output: z.array(z.object({ type: z.string() }).passthrough()),
  usage: z
    .object({
      input_tokens: z.number().int().nonnegative(),
      output_tokens: z.number().int().nonnegative(),
    })
    .passthrough(),
})

type Response = z.infer<typeof result>
type Phase = 'idle' | 'requested' | 'generating' | 'accounting' | 'uncertain'
type Actions = TurnHandlers & {
  send(event: object): void
  finish(): void
  closed(): boolean
}

// One owner turn may need a tool result and another response. Check the budget
// before each generation and discard interrupted proposals before any save.
export class RealtimeTurns {
  private phase: Phase = 'idle'
  private count = 0
  private low = false
  private snapshot?: string
  private final = false
  private pending = false
  private speaking = false
  private turn = 0
  private responseTurn = 0
  private responseId?: string
  private stoppedId?: string
  private readonly measured = new Set<string>()
  private readonly dispatched = new Set<string>()

  constructor(
    private readonly owner: string,
    private readonly id: string,
    private readonly limit: number,
    private readonly actions: Actions,
  ) {}

  get settled() {
    return this.phase === 'idle'
  }

  allowance(allowed: boolean | 'low') {
    if (!allowed) this.actions.finish()
    if (allowed === 'low') this.low = true
  }

  update(context: string) {
    this.snapshot = context
    this.flush()
  }

  private flush() {
    if (
      !this.snapshot ||
      !this.settled ||
      this.speaking ||
      this.final ||
      this.actions.closed()
    )
      return
    this.actions.send(contextItem(this.snapshot))
    this.snapshot = undefined
  }

  async receive(event: ProviderEvent) {
    if (this.actions.closed()) return
    switch (event.type) {
      case 'input_audio_buffer.speech_started':
        this.turn++
        this.speaking = true
        this.pending = false
        return
      case 'input_audio_buffer.committed':
        this.speaking = false
        this.pending = true
        this.respond()
        return
      case 'response.created':
        this.beginResponse(event.response)
        return
      case 'response.done':
        await this.completeResponse(result.parse(event.response))
        return
      case 'output_audio_buffer.cleared':
      case 'output_audio_buffer.stopped':
        if (this.responseId && event.response_id === this.responseId) {
          // Interruption can clear the last spoken answer in place of a stop.
          // Earlier interruptions yield to the caller's next committed turn.
          if (event.type === 'output_audio_buffer.cleared' && !this.final)
            return
          this.stoppedId = this.responseId
          if (this.settled) this.afterPlayback()
        }
    }
  }

  private respond() {
    this.flush()
    if (
      !this.pending ||
      this.speaking ||
      !this.settled ||
      this.final ||
      this.actions.closed()
    )
      return
    this.pending = false
    this.responseTurn = this.turn
    this.responseId = undefined
    this.phase = 'requested'
    this.count++
    this.final = this.low || this.count === this.limit
    const response = this.final
      ? {
          tool_choice: 'none',
          instructions:
            'The call limit is near. Acknowledge a confirmed save if any, then briefly offer to continue in Chat. Never claim an unconfirmed action.',
        }
      : {}
    this.actions.send({ type: 'response.create', response })
  }

  private beginResponse(response: unknown) {
    if (this.phase !== 'requested') {
      this.phase = 'uncertain'
      throw new Error('Unexpected generation.')
    }
    this.responseId = z.object({ id: result.shape.id }).parse(response).id
    this.phase = 'generating'
  }

  private async completeResponse(response: Response) {
    if (this.measured.has(response.id)) return
    if (this.phase !== 'generating' || response.id !== this.responseId) {
      this.phase = 'uncertain'
      throw new Error('Unexpected response.')
    }
    this.measured.add(response.id)
    this.phase = 'accounting'
    const allowed = await this.actions.onUsage(
      this.owner,
      this.id,
      response.id,
      response.usage,
    )
    if (!allowed) throw new Error('No call allowance left.')
    this.allowance(allowed)
    if (this.actions.closed()) return

    if (response.status === 'completed' && this.turn === this.responseTurn) {
      await this.authorizeTool(response)
    }
    if (!['completed', 'cancelled', 'incomplete'].includes(response.status))
      throw new Error('Failed generation.')
    this.phase = 'idle'

    if (
      this.final &&
      (response.status !== 'completed' || !response.output.length)
    ) {
      this.actions.finish()
      return
    }
    // WebRTC playback can finish before metering or after the model's response.done.
    if (this.stoppedId === response.id) this.afterPlayback()
    else this.respond()
  }

  private async authorizeTool(response: Response) {
    const items = response.output.filter(
      (item) => item.type === 'function_call',
    )
    if (!items.length) return
    if (items.length !== 1 || this.final)
      throw new Error('Unexpected function count.')
    const item = functionItem.parse(items[0])
    if (this.dispatched.has(item.call_id))
      throw new Error('Duplicate function.')
    const args = (item.name === 'note' ? note : recall).parse(
      JSON.parse(item.arguments),
    )
    this.dispatched.add(item.call_id)
    const outcome = await this.actions.onTool(
      this.owner,
      item.name,
      args,
      this.id + ':' + item.call_id,
    )
    if (this.actions.closed()) return

    const output = JSON.stringify(outcome)
    if (!output || output.length > 8192)
      throw new Error('Invalid private result.')
    this.actions.send({
      type: 'conversation.item.create',
      item: { type: 'function_call_output', call_id: item.call_id, output },
    })
    if (this.turn === this.responseTurn) this.pending = true
  }

  private afterPlayback() {
    if (this.final) {
      this.actions.finish()
      return
    }
    if (this.low) this.pending = true
    this.respond()
  }
}
