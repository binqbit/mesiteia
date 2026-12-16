import type { SessionEvents, VoiceSession } from './session'

type LocalPack = { langs: string[]; processLocally: true }
type Recognizer = {
  lang: string
  processLocally: boolean
  continuous: boolean
  interimResults: boolean
  onstart: () => void
  onresult: (event: {
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>
  }) => void
  onerror: (event: { error: string }) => void
  onend: () => void
  start(): void
  abort(): void
}
type SpeechEngine = {
  new (): Recognizer
  available(options: LocalPack): Promise<string>
}
const pack: LocalPack = { langs: ['en-US'], processLocally: true }

function localEngine() {
  const browser = window as Window & {
    SpeechRecognition?: SpeechEngine
    webkitSpeechRecognition?: SpeechEngine
  }
  const engine = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
  // On older implementations, assigning processLocally only adds a JS property.
  // Never start those engines, which can send speech to a remote recognizer.
  if (
    engine &&
    'processLocally' in engine.prototype &&
    typeof engine.available === 'function'
  )
    return engine
}

export async function availableEngine() {
  try {
    const engine = localEngine()
    if (engine && (await engine.available(pack)) === 'available') return engine
  } catch {
    // An embedded host may deny access to on-device speech recognition.
    return undefined
  }
}

// Accessibility mode alternates recognition and playback to avoid capturing replies.
export class DeviceSpeech implements VoiceSession {
  private engine?: SpeechEngine
  private recognizer?: Recognizer
  private restart?: number
  private speaking?: SpeechSynthesisUtterance
  private waiting = false

  constructor(
    private readonly events: SessionEvents,
    private readonly onTurn: (text: string) => Promise<string>,
  ) {}

  async start() {
    this.engine = await availableEngine()
    if (!this.events.active()) return
    if (!this.engine) {
      this.events.fail(
        'On-device English recognition is unavailable. You can continue in Chat.',
      )
      return
    }
    // Some browsers populate the local voice list asynchronously.
    window.speechSynthesis?.getVoices()
    this.listen()
  }

  private schedule() {
    if (
      !this.events.active() ||
      this.events.muted() ||
      this.waiting ||
      this.speaking
    )
      return
    window.clearTimeout(this.restart)
    this.restart = window.setTimeout(() => this.listen(), 150)
  }

  private listen() {
    if (
      !this.engine ||
      !this.events.active() ||
      this.events.muted() ||
      this.waiting ||
      this.speaking ||
      this.recognizer
    )
      return
    try {
      const input = new this.engine()
      this.recognizer = input
      input.processLocally = true
      if (!input.processLocally) throw new Error('No local recognizer.')
      input.lang = 'en-US'
      input.continuous = false
      input.interimResults = false
      input.onstart = () => {
        if (input === this.recognizer) this.events.activity('listening')
      }
      input.onerror = ({ error }) => {
        if (input !== this.recognizer || error === 'no-speech') return
        this.events.fail(
          error === 'not-allowed'
            ? 'Allow microphone access or use Chat.'
            : 'On-device recognition stopped. Try again or use Chat.',
        )
      }
      input.onend = () => {
        if (input !== this.recognizer) return
        this.recognizer = undefined
        this.schedule()
      }
      input.onresult = ({ results }) => {
        if (
          !this.events.active() ||
          this.events.muted() ||
          input !== this.recognizer
        )
          return
        const text = Array.from(results)
          .filter((r) => r.isFinal)
          .map((r) => r[0].transcript)
          .join(' ')
          .trim()
        if (!text) return
        this.stopListening()
        void this.reply(text)
      }
      input.start()
    } catch {
      this.events.fail(
        'On-device recognition could not start. Use Chat instead.',
      )
    }
  }

  private async reply(text: string) {
    this.waiting = true
    this.events.activity('thinking')
    try {
      const answer = await this.onTurn(text)
      if (!this.events.active()) return
      if (!answer) {
        this.events.fail(
          'No reply was received. Check Chat before repeating anything.',
        )
        return
      }
      this.readAloud(answer)
    } catch {
      this.events.fail(
        'The reply was interrupted. Check Chat before repeating anything.',
      )
    } finally {
      this.waiting = false
      if (!this.speaking) this.events.activity('listening')
      this.schedule()
    }
  }

  private readAloud(answer: string) {
    const synth = window.speechSynthesis
    const voice = synth
      ?.getVoices()
      .find((v) => v.localService && /^en(-|_)/i.test(v.lang))
    if (!voice) {
      this.events.notice(
        'Your reply is in Chat. No local English voice is available for playback.',
      )
      return
    }
    const output = new SpeechSynthesisUtterance(answer)
    output.voice = voice
    output.lang = voice.lang
    const finished = (event: SpeechSynthesisEvent) => {
      if (!this.events.active() || output !== this.speaking) return
      this.speaking = undefined
      this.events.activity('listening')
      if (event.type === 'error')
        this.events.notice('Playback stopped. Your reply is in Chat.')
      this.schedule()
    }
    output.onend = finished
    output.onerror = finished
    this.speaking = output
    this.events.activity('speaking')
    synth.speak(output)
  }

  mute(muted: boolean) {
    // Muting disables capture only. A reply already in flight may still play.
    if (muted) this.stopListening()
    else this.schedule()
  }

  private stopListening() {
    window.clearTimeout(this.restart)
    const previous = this.recognizer
    this.recognizer = undefined
    previous?.abort()
  }

  stop() {
    this.stopListening()
    if (this.speaking) {
      this.speaking = undefined
      window.speechSynthesis.cancel()
    }
  }
}
