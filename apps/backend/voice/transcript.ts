import { z } from 'zod'
import {
  speechLanguage,
  languageEvidence,
} from '../../../libs/assistant/language'
import type { ProviderEvent } from './openai'
import type { TurnHandlers } from './turns'

export interface VoiceTranscript {
  seq: number
  role: 'user' | 'assistant'
  text: string
  interrupted: boolean
}
export type TranscriptWriter = (
  owner: string,
  id: string,
  entry: VoiceTranscript,
) => Promise<void>

const usage = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('tokens'),
    input_tokens: z.int().nonnegative(),
    output_tokens: z.int().nonnegative(),
  }),
  z.object({
    type: z.literal('duration'),
    seconds: z.number().nonnegative(),
  }),
])

const audioMessage = z.tuple([
  z.object({
    type: z.literal('message'),
    role: z.literal('assistant'),
    content: z.tuple([
      z.object({
        type: z.literal('output_audio'),
        transcript: z.string(),
      }),
    ]),
  }),
])

type Output = {
  seq: number
  text?: string
  completed?: boolean
  played?: boolean
}

// A generated transcript may describe audio the caller never heard. Release
// text only when both generation and WebRTC playout finished for that response.
// No deltas, input buffers or audio are collected.
export class CallTranscript {
  private sequence = 0
  private readonly inputs = new Map<string, number>()
  private readonly speech = new Map<
    number,
    ReturnType<typeof languageEvidence>
  >()
  private readonly awaiting = new Set<string>()
  private readonly outputs = new Map<string, Output>()
  private readonly done = new Set<string>()
  private readonly writes = new Set<Promise<void>>()
  private certain = true
  private missingUsage = false
  private closed = false
  private playbackStopped = false
  private finishTail?: () => void

  constructor(
    private readonly owner: string,
    private readonly id: string,
    private readonly write: TranscriptWriter,
    private readonly meter: TurnHandlers['onUsage'],
    private readonly limit: (allowed: boolean | 'low') => void,
  ) {}

  get awaitingInput() {
    return this.inputs.size > 0
  }

  awaitingTranscript(item: string) {
    return this.awaiting.has(item)
  }

  // Recognition can finish out of order or fail. Use the original audio
  // order among available results without retaining the words.
  language(initial?: string) {
    const ordered = [...this.speech].sort(([a], [b]) => a - b)
    const state = speechLanguage(
      ordered.map(([, entry]) => entry),
      initial,
    )
    // A greeting can guide its own reply. It must not override later audio
    // while that turn is still being transcribed or cannot be identified.
    if (state?.tentative) {
      const latest = ordered.at(-1)
      if (!latest?.[1].language) return
      for (const seq of this.inputs.values()) if (seq > latest[0]) return
    }
    return state?.language
  }

  observe(event: ProviderEvent) {
    if (this.closed) return
    const input = event.item_id
    if (typeof input === 'string' && !this.done.has(input)) {
      if (this.playbackStopped && !this.awaiting.has(input)) return
      switch (event.type) {
        case 'input_audio_buffer.speech_started':
        case 'input_audio_buffer.committed':
          if (!this.inputs.has(input)) this.inputs.set(input, ++this.sequence)
          if (event.type === 'input_audio_buffer.committed')
            this.awaiting.add(input)
          return
        case 'conversation.item.input_audio_transcription.completed':
        case 'conversation.item.input_audio_transcription.failed': {
          const seq = this.inputs.get(input) ?? ++this.sequence
          this.done.add(input)
          this.inputs.delete(input)
          this.awaiting.delete(input)
          const complete = event.type.endsWith('.completed')
          if (complete) this.track(this.charge(input, event.usage))
          const text =
            complete && typeof event.transcript === 'string'
              ? event.transcript.trim()
              : ''
          if (!this.playbackStopped)
            this.speech.set(seq, languageEvidence(text))
          this.save({ seq, role: 'user', text, interrupted: !text })
          if (!this.awaiting.size) this.finishTail?.()
          return
        }
      }
    }
    if (this.playbackStopped) return
    const response = event.response as
      { id?: string; status?: string; output?: unknown } | undefined
    const id = event.response_id ?? response?.id
    if (typeof id !== 'string' || this.done.has(id)) return
    switch (event.type) {
      case 'output_audio_buffer.started':
        this.output(id)
        break
      case 'response.output_audio_transcript.done':
        if (typeof event.transcript === 'string')
          this.output(id).text = event.transcript.trim()
        break
      case 'response.done': {
        // The complete audio message can arrive before playout starts.
        // Keep the text pending until the matching buffer has stopped.
        const final = audioMessage.safeParse(response?.output)
        if (final.success) {
          const text = final.data[0].content[0].transcript.trim()
          if (text) this.output(id).text = text
        }
        if (!this.outputs.has(id)) return
        this.output(id).completed = response?.status === 'completed'
        break
      }
      case 'output_audio_buffer.stopped':
      case 'output_audio_buffer.cleared':
        this.output(id).played = event.type === 'output_audio_buffer.stopped'
        break
      default:
        return
    }
    const part = this.outputs.get(id)!
    if (part.played === false || part.completed === false)
      this.finish(id, part, '')
    else if (part.played && part.completed && part.text)
      this.finish(id, part, part.text)
  }

  private output(id: string) {
    if (!this.outputs.has(id)) this.outputs.set(id, { seq: ++this.sequence })
    return this.outputs.get(id)!
  }

  private finish(id: string, part: Output, text: string) {
    this.done.add(id)
    this.outputs.delete(id)
    this.save({ seq: part.seq, role: 'assistant', text, interrupted: !text })
  }

  private save(entry: VoiceTranscript) {
    this.track(
      this.write(this.owner, this.id, entry).catch(() => {
        console.error('Could not save a private call entry.')
      }),
    )
  }

  private async charge(input: string, raw: unknown) {
    const parsed = usage.safeParse(raw)
    if (!parsed.success) {
      this.missingUsage = true
      return
    }
    const result = parsed.data
    const counts =
      result.type === 'tokens'
        ? result
        : {
            input_tokens: 0,
            output_tokens: 0,
            seconds: result.seconds,
          }
    const allowed = await this.meter(this.owner, this.id, 'asr:' + input, {
      ...counts,
      transcription: true,
    })
    this.limit(allowed)
  }

  private track(operation: Promise<void>) {
    const work = operation.catch(() => {
      this.certain = false
      this.limit(false)
    })
    this.writes.add(work)
    void work.finally(() => this.writes.delete(work))
  }

  stopPlayback(collectUsage = false) {
    this.playbackStopped = true
    for (const [id, part] of this.outputs) this.finish(id, part, '')
    if (collectUsage && this.awaiting.size)
      return new Promise<void>((resolve) => {
        this.finishTail = resolve
      })
  }

  async close(maxSeconds: number) {
    this.closed = true
    this.stopPlayback()
    for (const seq of this.inputs.values()) {
      this.save({ seq, role: 'user', text: '', interrupted: true })
    }
    if (this.awaiting.size || this.missingUsage) {
      // A committed segment may outlive its socket. Charge a single conservative
      // estimate for all missing ASR receipts, never one full call per segment.
      this.track(
        this.charge('estimate', { type: 'duration', seconds: maxSeconds }),
      )
    }
    await Promise.all(this.writes)
    return this.certain
  }
}
