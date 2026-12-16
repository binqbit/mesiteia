import type { SessionEvents, VoiceSession } from './session'
import type { LanguageState } from '../../../../libs/common/language'
import {
  installedLocale,
  languageName,
  localVoice,
  type LocalPacks,
} from './device-locale'

export interface DeviceReply {
  answer: string
  language?: LanguageState
  spokenLanguage?: string
}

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
type SpeechEngine = LocalPacks & {
  new (): Recognizer
}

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

export async function availableEngine(language?: string) {
  try {
    const engine = localEngine()
    if (!engine) return
    const locale = await installedLocale(engine, language)
    if (locale) return { engine, locale }
  } catch {
    // A host can block access to browser speech services altogether.
    return undefined
  }
}

// Accessibility mode alternates recognition and playback to avoid capturing replies.
export class DeviceSpeech implements VoiceSession {
  private device?: { engine: SpeechEngine; locale: string }
  private recognizer?: Recognizer
  private restart?: number
  private speaking?: SpeechSynthesisUtterance
  private waiting = false

  constructor(
    private readonly events: SessionEvents,
    private readonly onTurn: (text: string) => Promise<DeviceReply>,
    private preferred?: string,
  ) {}

  async start() {
    this.device = await availableEngine(this.preferred)
    if (!this.events.active()) return
    if (!this.device) {
      this.events.fail(
        'On-device recognition is unavailable. You can continue in Chat.',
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
      !this.device ||
      !this.events.active() ||
      this.events.muted() ||
      this.waiting ||
      this.speaking ||
      this.recognizer
    )
      return
    try {
      const { engine, locale } = this.device
      const input = new engine()
      this.recognizer = input
      input.processLocally = true
      if (!input.processLocally) throw new Error('No local recognizer.')
      input.lang = locale
      input.continuous = false
      input.interimResults = false
      input.onstart = () => {
        if (input !== this.recognizer) return
        this.events.recognitionLanguage?.(languageName(locale))
        this.events.activity('listening')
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
    this.events.notice('')
    this.events.activity('thinking')
    try {
      const {
        answer,
        language: state,
        spokenLanguage,
      } = await this.onTurn(text)
      if (!this.events.active()) return
      if (!answer) {
        this.events.fail(
          'No reply was received. Check Chat before repeating anything.',
        )
        return
      }
      const language = state?.language
      if (this.device && language && language !== this.preferred) {
        const locale = await installedLocale(
          this.device.engine,
          language,
          this.device.locale,
        )
        if (!this.events.active()) return
        if (locale) this.device.locale = locale
        this.preferred = language
      }
      this.readAloud(answer, spokenLanguage)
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

  private readAloud(answer: string, spokenLanguage?: string) {
    if (!this.device) return
    const synth = window.speechSynthesis
    const input = this.device.locale
    // A translated answer can use another voice for this utterance only.
    const language = spokenLanguage ?? this.preferred ?? input.split('-')[0]
    const voice = localVoice(synth?.getVoices() ?? [], language, input)
    if (!voice) {
      this.events.notice(
        'Your reply is in Chat. No matching local voice is available.',
      )
      return
    }
    const output = new SpeechSynthesisUtterance(answer)
    output.voice = voice
    output.lang = voice.lang.replaceAll('_', '-')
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
