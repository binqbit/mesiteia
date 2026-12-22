import { z } from 'zod'
import type { ProviderEvent } from './openai'
import { contextItem, spokenResponse } from './dialogue'
import {
  listenOnly,
  readDecision,
  readTool,
  type VoiceToolName,
  type VoiceToolArgs,
} from './tools'
import { Playback } from './playback'
import { TaskNotice } from './notice'

type Usage = Record<string, unknown>
export interface TurnHandlers {
  onTool(
    owner: string,
    name: VoiceToolName,
    args: VoiceToolArgs,
    operationId: string,
  ): Promise<unknown>
  onUsage(
    owner: string,
    id: string,
    responseId: string,
    usage: Usage,
  ): Promise<boolean | 'low'>
}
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
  privateOnly: boolean
  send(event: object): void
  language(): string | undefined
  awaitingTranscript(item: string): boolean
  finish(): void
  closed(): boolean
}

// Give the existing transcription a short chance to guide this very reply.
// When recognition is slow, the Realtime model still has the native audio.
const transcriptGraceMs = 200

// One owner turn may need a tool result and another response. Check the budget
// before each generation and discard interrupted proposals before any save.
export class RealtimeTurns {
  private phase: Phase = 'idle'
  private count = 0
  private low = false
  private snapshot?: string
  private readonly notice = new TaskNotice()
  private reporting = false
  private final = false
  private pending?: 'caller' | 'tool'
  private waiting?: { item: string; timer: ReturnType<typeof setTimeout> }
  private quiet = false
  private classifying = false
  private endTimer?: ReturnType<typeof setTimeout>
  private readonly playback: Playback
  private speaking = false
  private turn = 0
  private responseTurn = 0
  private responseId?: string
  private accounting?: Promise<void>
  private finishTail?: () => void
  private stoppedId?: string
  private readonly committed = new Set<string>()
  private readonly measured = new Set<string>()
  private readonly dispatched = new Set<string>()

  constructor(
    private readonly owner: string,
    private readonly id: string,
    private readonly limit: number,
    private readonly actions: Actions,
  ) {
    this.playback = new Playback(
      actions.send,
      () => (this.phase === 'generating' ? this.responseId : undefined),
      actions.finish,
    )
  }

  stop(collectUsage: boolean) {
    this.notice.cancel()
    this.stopWaiting()
    this.playback.release()
    clearTimeout(this.endTimer)
    if (!collectUsage) return
    let receipt: Promise<void> | undefined
    if (this.phase === 'requested' || this.phase === 'generating') {
      receipt = new Promise<void>((resolve) => {
        this.finishTail = () => {
          this.finishTail = undefined
          resolve()
        }
      })
    }
    try {
      // Before response.created, cancel the default conversation.
      if (this.phase === 'requested')
        this.actions.send({ type: 'response.cancel' })
      // Stop playback even when only the input transcription is pending.
      this.playback.interrupt()
    } catch {
      this.finishTail?.()
    }
    return receipt
  }

  private get settled() {
    return this.phase === 'idle'
  }

  // A received response.done may still be writing usage or an accepted
  // task when the owner leaves. Stop the media first and drain only that
  // receipt. No pending generation is treated as confirmed.
  async drain() {
    try {
      await this.accounting
      return this.settled
    } catch {
      return false
    }
  }

  allowance(allowed: boolean | 'low') {
    if (!allowed) this.actions.finish()
    if (allowed === 'low') this.low = true
  }

  update(context: string, notify = false) {
    this.snapshot = context
    this.notice.update(
      context,
      notify && this.turn > 0 && !this.speaking && !this.quiet,
    )
    this.flush()
    this.announceWhenIdle()
  }

  private announceWhenIdle() {
    this.notice.afterPause(
      () =>
        this.settled &&
        !this.pending &&
        !this.speaking &&
        !this.playback.playing &&
        !this.low &&
        !this.final &&
        !this.quiet &&
        this.count + 1 < this.limit &&
        !this.endTimer &&
        !this.actions.closed(),
      (instructions) => {
        try {
          this.request(false, instructions)
        } catch {
          this.actions.finish()
        }
      },
    )
  }

  private flush() {
    // A background snapshot is a synthetic user item. Inserting one after
    // the caller or a tool result can turn that snapshot into the question.
    if (
      !this.snapshot ||
      !this.settled ||
      this.pending ||
      this.speaking ||
      this.final ||
      this.actions.closed()
    )
      return
    this.actions.send(contextItem(this.snapshot))
    this.snapshot = undefined
  }

  private stopWaiting() {
    clearTimeout(this.waiting?.timer)
    this.waiting = undefined
  }

  private callerCommitted(item: unknown) {
    this.stopWaiting()
    this.pending = 'caller'
    if (
      this.quiet ||
      this.playback.playing ||
      typeof item !== 'string' ||
      !this.actions.awaitingTranscript(item)
    )
      return this.respond()
    const timer = setTimeout(() => {
      this.waiting = undefined
      try {
        this.respond()
      } catch {
        this.actions.finish()
      }
    }, transcriptGraceMs)
    timer.unref()
    this.waiting = { item, timer }
  }

  async receive(event: ProviderEvent) {
    if (this.finishTail) {
      if (event.type !== 'response.created' && event.type !== 'response.done')
        return
    } else if (this.actions.closed() || this.endTimer) return
    switch (event.type) {
      case 'input_audio_buffer.speech_started':
        this.notice.cancel()
        this.stopWaiting()
        this.turn++
        this.speaking = true
        this.pending = undefined
        this.playback.listen()
        return
      case 'input_audio_buffer.speech_stopped':
        this.playback.stopGuard()
        return
      case 'input_audio_buffer.committed':
        if (typeof event.item_id === 'string') {
          if (this.committed.has(event.item_id)) return
          this.committed.add(event.item_id)
        }
        this.notice.cancel()
        if (!this.speaking) this.turn++
        this.speaking = false
        this.playback.release()
        this.callerCommitted(event.item_id)
        return
      case 'conversation.item.input_audio_transcription.completed':
      case 'conversation.item.input_audio_transcription.failed':
        if (this.waiting && this.waiting.item === event.item_id) {
          this.stopWaiting()
          this.respond()
        }
        return
      case 'response.created':
        this.beginResponse(event.response)
        return
      case 'response.done': {
        const response = result.parse(event.response)
        if (this.measured.has(response.id)) return
        this.accounting = this.completeResponse(response)
        this.finishTail?.()
        await this.accounting
        return
      }
      case 'output_audio_buffer.started':
        if (typeof event.response_id === 'string')
          this.playback.started(event.response_id)
        return
      case 'output_audio_buffer.cleared':
      case 'output_audio_buffer.stopped':
        if (typeof event.response_id === 'string')
          this.playback.stopped(event.response_id)
        if (this.responseId && event.response_id === this.responseId) {
          // Interruption can clear the last spoken answer in place of a stop.
          // Earlier interruptions yield to the caller's next committed turn.
          if (event.type === 'output_audio_buffer.cleared' && !this.final)
            return
          this.stoppedId = this.responseId
          if (this.settled) this.afterPlayback()
        } else {
          // A short silent classification may finish before an older reply.
          this.respond()
        }
    }
  }

  private respond() {
    this.flush()
    if (!this.pending) {
      this.announceWhenIdle()
      return
    }
    if (
      this.endTimer ||
      this.waiting ||
      (this.pending === 'tool' && this.playback.playing) ||
      this.speaking ||
      !this.settled ||
      this.final ||
      this.actions.closed()
    )
      return
    const last = this.low || this.count + 1 === this.limit
    // A last brief acknowledgement must not cut off the current reply.
    if (last && this.playback.playing) return
    if (last && this.quiet) {
      this.actions.finish()
      return
    }
    this.pending = undefined
    this.request(last)
  }

  private request(last: boolean, notice?: string) {
    this.reporting = !!notice
    this.classifying = this.quiet || this.playback.playing
    this.responseTurn = this.turn
    this.responseId = undefined
    this.count++
    this.final = last
    this.phase = 'requested'
    const response = this.classifying
      ? listenOnly(this.quiet)
      : spokenResponse(
          this.actions.language(),
          last,
          notice,
          this.actions.privateOnly,
        )
    this.actions.send({ type: 'response.create', response })
  }

  private beginResponse(response: unknown) {
    if (this.phase !== 'requested') {
      this.phase = 'uncertain'
      throw new Error('Unexpected generation.')
    }
    this.responseId = z.object({ id: result.shape.id }).parse(response).id
    this.phase = 'generating'
    if (!this.speaking && this.responseTurn !== this.turn)
      this.playback.interrupt()
    else this.playback.generationStarted()
  }

  private async completeResponse(response: Response) {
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
    if (this.phase !== 'accounting') return
    if (
      !this.actions.closed() &&
      response.status === 'completed' &&
      this.turn === this.responseTurn
    ) {
      await this.authorizeTool(response)
    }
    if (!['completed', 'cancelled', 'incomplete'].includes(response.status))
      throw new Error('Failed generation.')
    if (this.phase !== 'accounting') return
    this.phase = 'idle'
    if (this.actions.closed()) return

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
    if (items.length !== 1 || this.final || this.reporting)
      throw new Error('Unexpected function count.')
    if (this.classifying) {
      const { call_id, action } = readDecision(items[0], this.quiet)
      this.claim(call_id)
      if (action !== 'wait') this.playback.interrupt()
      if (action === 'wait' || action === 'yield' || action === 'answer') {
        this.receipt(call_id, { decision: action }, action === 'answer')
        return
      }
      await this.dispatch('control', { action }, call_id)
      return
    }
    const { name, args, call_id } = readTool(items[0])
    this.claim(call_id)
    if (!args) {
      this.receipt(
        call_id,
        {
          error:
            'Invalid fields. Check required details and ask only if unclear.',
        },
        true,
      )
    } else if (name === 'wait_for_user') {
      this.receipt(call_id, { waiting: true }, false)
    } else {
      const preamble = response.output.some(
        (item) => item.type === 'message' && item.status !== 'incomplete',
      )
      await this.dispatch(name, args, call_id, preamble)
    }
  }

  private claim(id: string) {
    if (this.dispatched.has(id)) throw new Error('Duplicate function.')
    this.dispatched.add(id)
  }

  private async dispatch(
    name: VoiceToolName,
    args: VoiceToolArgs,
    callId: string,
    preamble = false,
  ) {
    const outcome = await this.actions
      .onTool(this.owner, name, args, this.id + ':' + callId)
      .catch(() => ({
        error: 'Outcome unconfirmed. Check status before any retry.',
      }))
    if (this.actions.closed()) return
    const error = !!outcome && typeof outcome === 'object' && 'error' in outcome
    if (name === 'control') {
      if (args.action === 'quiet') {
        this.notice.cancel()
        this.quiet = true
      }
      if (args.action === 'resume' && !error) this.quiet = false
      if (args.action === 'end') {
        // Give the browser one poll to observe the hangup and close its mic.
        this.endTimer = setTimeout(this.actions.finish, 1000)
        this.endTimer.unref()
      }
    }
    const acknowledged =
      name === 'volume' ||
      (preamble &&
        name === 'task' &&
        (args.action === 'accept' || args.action === 'update'))
    const answer = !this.quiet && !this.endTimer && (!acknowledged || error)
    this.receipt(callId, outcome, answer)
  }

  private receipt(call_id: string, outcome: unknown, answer: boolean) {
    const output = JSON.stringify(outcome)
    if (!output || output.length > 8192)
      throw new Error('Invalid private result.')
    this.actions.send({
      type: 'conversation.item.create',
      item: { type: 'function_call_output', call_id, output },
    })
    if (answer && this.turn === this.responseTurn) this.pending = 'tool'
  }

  private afterPlayback() {
    if (this.final) {
      this.actions.finish()
      return
    }
    if (this.low && !this.quiet) this.pending ??= 'tool'
    this.respond()
  }
}
