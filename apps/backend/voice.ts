import { randomUUID } from 'node:crypto'
import type { Result } from '../../libs/common/contract'
import {
  RealtimeConnection,
  VoiceSetupError,
  validateOffer,
  type Transport,
} from './voice/openai'
import { RealtimeTurns, type TurnHandlers } from './voice/turns'
import { CallTranscript, type TranscriptWriter } from './voice/transcript'
import { contextLimit } from './voice/dialogue'
import { limits } from './voice/limits'

export { VoiceSetupError, validateOffer }
export type { VoiceTranscript } from './voice/transcript'
export type { VoiceToolName, VoiceToolArgs } from './voice/tools'

export interface RealtimeOptions extends TurnHandlers {
  enabled: boolean
  apiKey?: string
  maxSeconds?: number
  maxResponses?: number
  maxOutputTokens?: number
  onTranscript?: TranscriptWriter
  onEnd?(owner: string, id: string, confirmed: boolean): Promise<void>
}

function limit(value: number, max: number) {
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new Error('Invalid call limit.')
  }
  return value
}

type Call = {
  owner: string
  connection: RealtimeConnection
  turns: RealtimeTurns
  transcript?: CallTranscript
  opening?: Promise<string>
  timer?: ReturnType<typeof setTimeout>
  closing?: Promise<void>
}

// The last response and its input transcription can finish in either order.
// Share a single grace period, even if only one of the receipts arrives.
function waitForReceipts(...pending: (Promise<void> | undefined)[]) {
  if (!pending.some(Boolean)) return
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, 850)
  })
  return Promise.race([Promise.all(pending), timeout]).finally(() => {
    clearTimeout(timer)
  })
}

// One active call per owner on this API instance. Durable admission and billing
// are owned by the caller. A failed termination never confirms final charges.
export class RealtimeCalls {
  private readonly calls = new Map<string, Call>()
  private readonly seconds: number
  private readonly responses: number
  private readonly tokens: number
  private stopped = false

  constructor(
    private readonly options: RealtimeOptions,
    private readonly transport?: Transport,
  ) {
    this.seconds = limit(options.maxSeconds ?? limits.maxSeconds, 3600)
    this.responses = limit(options.maxResponses ?? limits.maxResponses, 100)
    this.tokens = limit(options.maxOutputTokens ?? limits.maxOutputTokens, 4096)
  }

  async open(
    owner: string,
    sdp: string,
    context = '',
    language?: string,
    privateOnly = false,
  ): Promise<NonNullable<Result['call']>> {
    if (
      this.stopped ||
      !owner ||
      !this.options.enabled ||
      !this.options.apiKey
    ) {
      throw new Error('Live calls are disabled.')
    }
    if (context.length > contextLimit)
      throw new Error('Call context too large.')
    validateOffer(sdp)
    if ([...this.calls.values()].some((call) => call.owner === owner)) {
      throw new Error('A call is already active.')
    }

    const id = randomUUID()
    const connection = new RealtimeConnection(
      this.options.apiKey,
      this.transport,
    )
    const turns = new RealtimeTurns(owner, id, this.responses, {
      privateOnly,
      send: (event) => connection.send(event),
      finish: () => void this.finish(id, call),
      closed: () => this.stopped || !!call.closing,
      language: () => call.transcript?.language(language) ?? language,
      awaitingTranscript: (item) =>
        call.transcript?.awaitingTranscript(item) ?? false,
      onUsage: (...args) => this.options.onUsage(...args),
      onTool: async (...args) => {
        // A pending utterance can retract a note or a teammate request.
        if (
          (args[1] === 'note' || args[1] === 'colleague') &&
          call.transcript?.awaitingInput
        )
          return {
            ...(args[1] === 'note' ? { saved: false } : { delivered: false }),
            error: 'Still confirming the caller’s request.',
          }
        return this.options.onTool(...args)
      },
    })
    const call: Call = { owner, connection, turns }
    if (this.options.onTranscript) {
      call.transcript = new CallTranscript(
        owner,
        id,
        this.options.onTranscript,
        this.options.onUsage,
        (allowed) => turns.allowance(allowed),
      )
    }
    this.calls.set(id, call)

    try {
      call.opening = connection.open(
        owner,
        sdp,
        !!call.transcript,
        this.tokens,
        {
          onEvent: (event) => {
            call.transcript?.observe(event)
            return turns.receive(event)
          },
          onLost: () => void this.finish(id, call),
        },
        privateOnly,
      )
      const answer = await call.opening
      if (call.closing || this.stopped)
        throw new Error('Voice setup cancelled.')
      if (context) turns.update(context)
      call.timer = setTimeout(
        () => void this.finish(id, call, true),
        this.seconds * 1000,
      )
      call.timer.unref()
      return { id, sdp: answer, seconds: this.seconds }
    } catch (error) {
      await this.finish(id, call)
      if (error instanceof VoiceSetupError) throw error
      throw new VoiceSetupError('control')
    } finally {
      delete call.opening
    }
  }

  update(owner: string, id: string, context: string, notify = false) {
    const call = this.calls.get(id)
    if (
      !call ||
      call.owner !== owner ||
      call.closing ||
      call.opening ||
      !context ||
      context.length > contextLimit
    )
      return false
    try {
      call.turns.update(context, notify)
      return true
    } catch {
      void this.finish(id, call)
      return false
    }
  }

  async end(owner: string, id: string) {
    const call = this.calls.get(id)
    if (call?.owner === owner) await this.finish(id, call, true)
  }

  async close() {
    this.stopped = true
    // Setup is time-bounded. If it succeeds during shutdown, hang up the new
    // provider session before disposing of the owner's database connection.
    const pending = [...this.calls]
    await Promise.allSettled(pending.map(([, call]) => call.opening))
    await Promise.all(pending.map(([id, call]) => this.finish(id, call)))
  }

  private finish(id: string, call: Call, collectUsage = false): Promise<void> {
    if (call.closing) return call.closing
    clearTimeout(call.timer)
    const tail = waitForReceipts(
      call.transcript?.stopPlayback(collectUsage),
      call.turns.stop(collectUsage),
    )
    call.closing = Promise.resolve()
      .then(async () => {
        if (tail) await tail
        const ended = await call.connection.hangup()
        const metered = await call.transcript?.close(this.seconds)
        const settled = await call.turns.drain()
        await this.options.onEnd?.(
          call.owner,
          id,
          ended && metered !== false && settled,
        )
      })
      .catch(() => {
        // Keep the reservation and avoid exposing provider or caller information.
        console.error(
          'A voice session ended without a confirmed closing receipt.',
        )
      })
      .finally(() => {
        this.calls.delete(id)
      })
    return call.closing
  }
}
