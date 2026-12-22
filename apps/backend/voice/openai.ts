import { createHash } from 'node:crypto'
import WebSocket from 'ws'
import { z } from 'zod'
import { voiceInstructions } from './dialogue'
import { historyTokens } from './limits'
import { tools } from './tools'

const endpoint = 'https://api.openai.com/v1/realtime/calls'
const model = 'gpt-realtime-2.1-mini'
const setupMessages = {
  access:
    'OpenAI denied Realtime access. Ask the workspace owner to check the API key and voice model access.',
  capacity:
    'OpenAI cannot start another call. Check the project’s billing and rate limits, or use Chat.',
  request:
    'OpenAI rejected the audio setup. Try a fresh call in a current browser or use Chat.',
  connection:
    'The server could not reach OpenAI Realtime. Check the connection or use Chat.',
  control:
    'Could not establish an authorized voice session. Check the server’s Realtime WebSocket access or use Chat.',
} as const

// Only these messages may cross the API boundary. Provider bodies and socket
// diagnostics can include credentials, SDP or private session content.
export class VoiceSetupError extends Error {
  constructor(readonly reason: keyof typeof setupMessages) {
    super(setupMessages[reason])
  }
}

function rejectionReason(
  status: number,
): VoiceSetupError['reason'] | undefined {
  if ([401, 403, 404].includes(status)) return 'access'
  if (status === 402 || status === 429) return 'capacity'
  if ([400, 413, 415, 422].includes(status)) return 'request'
}

function session(limit: number, transcribe: boolean, privateOnly: boolean) {
  return {
    type: 'realtime',
    instructions: voiceInstructions(privateOnly),
    max_output_tokens: limit,
    output_modalities: ['audio'],
    reasoning: { effort: 'low' },
    audio: {
      input: {
        transcription: transcribe
          ? {
              model: 'gpt-4o-mini-transcribe',
              prompt:
                'Informal multilingual conversation. Preserve the original language, names, and code-switching. Ukrainian and Russian can occur in the same sentence with English technical terms. Do not translate or transliterate.',
            }
          : undefined,
        noise_reduction: { type: 'near_field' },
        turn_detection: {
          type: 'semantic_vad',
          eagerness: 'auto',
          interrupt_response: false,
          create_response: false,
        },
      },
      output: { voice: 'marin' },
    },
    parallel_tool_calls: false,
    tools: privateOnly
      ? tools.filter((tool) => tool.name !== 'colleague')
      : tools,
    truncation: {
      type: 'retention_ratio',
      retention_ratio: 0.8,
      token_limits: { post_instructions: historyTokens },
    },
  }
}

export type Transport = {
  fetch: typeof fetch
  connect(url: string, authorization: string): WebSocket
}
const provider: Transport = {
  fetch: globalThis.fetch,
  connect: (url, authorization) =>
    new WebSocket(url, {
      headers: { Authorization: authorization },
      handshakeTimeout: 4000,
      maxPayload: 256 * 1024,
    }),
}

type Session = ReturnType<typeof session>
const envelope = z.object({ type: z.string() }).passthrough()
export type ProviderEvent = z.infer<typeof envelope>
const settings = z.object({
  model: z.literal(model),
  audio: z.object({
    input: z.object({
      transcription: z.object({ model: z.string() }).nullish(),
      turn_detection: z.object({
        type: z.literal('semantic_vad'),
        create_response: z.literal(false),
        interrupt_response: z.literal(false),
      }),
    }),
  }),
  max_output_tokens: z.number().int(),
})

export function validateOffer(sdp: string) {
  // Never negotiate a browser data channel that could issue model commands.
  if (typeof sdp !== 'string' || sdp.length > 32768 || !isAudioOnly(sdp)) {
    throw new Error('Expected an audio-only call.')
  }
}

function isAudioOnly(sdp: string) {
  // In SDP, port zero declines a media stream. A one-way stream would leave
  // the caller talking without replies or listening without a microphone.
  return (
    /^v=0\r?\n/.test(sdp) &&
    /^m=audio [1-9]\d* /m.test(sdp) &&
    !/^a=(?:inactive|sendonly|recvonly)\s*$/im.test(sdp) &&
    sdp.match(/^[ \t]*m\s*=/gim)?.length === 1
  )
}

function parseProviderId(answer: Response) {
  const location = new URL(answer.headers.get('Location') ?? '', endpoint)
  const id = /^\/v1\/realtime\/calls\/(rtc_[A-Za-z0-9_-]+)$/.exec(
    location.pathname,
  )?.[1]
  if (location.origin !== 'https://api.openai.com' || !id)
    throw new Error('Invalid call location.')
  return id
}

interface Handlers {
  onEvent(event: ProviderEvent): Promise<void>
  onLost(): void
}

// One control channel per WebRTC peer. Neither SDP nor provider events are retained here.
export class RealtimeConnection {
  private providerId?: string
  private refusedBeforeCreation = false
  private socket?: WebSocket
  private readonly interrupts = new Set<string>()
  private serial = 0
  constructor(
    private readonly key: string,
    private readonly transport: Transport = provider,
  ) {}

  async open(
    owner: string,
    sdp: string,
    transcribe: boolean,
    tokens: number,
    handlers: Handlers,
    privateOnly = false,
  ) {
    const config = session(tokens, transcribe, privateOnly)
    const answer = await this.createCall(owner, sdp, config)
    this.providerId = parseProviderId(answer)
    const remote = await answer.text()
    if (!isAudioOnly(remote)) throw new Error('Invalid audio answer.')

    this.socket = this.transport.connect(
      'wss://api.openai.com/v1/realtime?call_id=' + this.providerId,
      'Bearer ' + this.key,
    )
    await this.attach(this.socket, config, handlers)
    return remote
  }

  private async createCall(owner: string, sdp: string, config: Session) {
    const body = new FormData()
    body.set('sdp', sdp)
    body.set('session', JSON.stringify({ ...config, model }))
    const response = await this.transport
      .fetch(endpoint, {
        method: 'POST',
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(7500),
        headers: {
          Authorization: 'Bearer ' + this.key,
          'OpenAI-Safety-Identifier': createHash('sha256')
            .update(owner)
            .digest('hex'),
        },
      })
      .catch(() => {
        throw new VoiceSetupError('connection')
      })
    if (!response.ok) {
      const reason = rejectionReason(response.status)
      this.refusedBeforeCreation = reason !== undefined
      await response.body?.cancel().catch(() => {
        // The HTTP status already determines the result. Never read the body.
      })
      throw new VoiceSetupError(reason ?? 'connection')
    }
    return response
  }

  send(event: object) {
    if (!this.socket) throw new Error('Voice control unavailable.')
    // A cancel or clear can cross an already-finished response on the wire.
    // Correlate those two best-effort events without suppressing other errors.
    if (
      'type' in event &&
      (event.type === 'response.cancel' ||
        event.type === 'output_audio_buffer.clear')
    ) {
      const event_id = 'interrupt_' + ++this.serial
      this.interrupts.add(event_id)
      event = { ...event, event_id }
    }
    this.socket.send(JSON.stringify(event))
  }

  private attach(socket: WebSocket, config: Session, handlers: Handlers) {
    return new Promise<void>((resolve, reject) => {
      let ready = false
      let failed = false
      const timeout = setTimeout(fail, 4500)
      function fail() {
        if (failed) return
        failed = true
        clearTimeout(timeout)
        reject(new Error('Voice control unavailable.'))
        handlers.onLost()
      }

      const receive = async (raw: WebSocket.RawData) => {
        if (failed) return
        const event = envelope.parse(JSON.parse(raw.toString()))
        if (event.type === 'error') {
          const error = event.error as
            { type?: string; event_id?: string } | undefined
          if (
            error?.type === 'invalid_request_error' &&
            error.event_id &&
            this.interrupts.delete(error.event_id)
          )
            return
          throw new Error('Provider reported an error.')
        }
        if (event.type === 'session.created') return
        if (event.type === 'session.updated') {
          const session = settings.parse(event.session)
          if (
            ready ||
            session.max_output_tokens !== config.max_output_tokens ||
            session.audio.input.transcription?.model !==
              config.audio.input.transcription?.model
          ) {
            throw new Error('Unexpected session configuration.')
          }
          ready = true
          clearTimeout(timeout)
          resolve()
          return
        }
        if (!ready) return
        await handlers.onEvent(event)
      }
      socket.once('open', () => {
        if (failed) return
        try {
          this.send({ type: 'session.update', session: config })
        } catch {
          fail()
        }
      })
      socket.on('error', fail)
      socket.once('close', fail)
      socket.on('message', (raw) => void receive(raw).catch(fail))
    })
  }

  async hangup(): Promise<boolean> {
    this.socket?.terminate()
    // A definitive refusal before allocation incurred no session charges.
    // A timeout, an unrecognized status or a missing call ID remains uncertain.
    if (!this.providerId) return this.refusedBeforeCreation
    try {
      const result = await this.transport.fetch(
        endpoint + '/' + this.providerId + '/hangup',
        {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + this.key },
          redirect: 'error',
          signal: AbortSignal.timeout(3000),
        },
      )
      return result.ok
    } catch {
      // A failed transport leaves provider termination unconfirmed. No blind retry.
      return false
    }
  }
}
