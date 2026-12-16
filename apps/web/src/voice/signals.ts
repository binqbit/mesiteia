import type { SessionEvents } from './session'

type Signal = { level: number; brightness: number }
export const silence: Signal = { level: 0, brightness: 0 }

export function measureSignal(
  samples: Float32Array,
  sampleRate: number,
): Signal {
  let energy = 0
  let changes = 0
  let previous = samples[0]
  for (const amplitude of samples) {
    energy += amplitude * amplitude
    changes += (amplitude - previous) ** 2
    previous = amplitude
  }
  // Show quiet speech as well as louder sounds, from -60 to -15 dBFS.
  const db = 10 * Math.log10(energy / samples.length)
  if (db <= -60) return silence
  // First differences emphasize higher frequencies. Scale to a bright
  // speech sound (~3.5 kHz) independently of device sample rate or volume.
  const reference = 2 * Math.sin((Math.PI * 3500) / sampleRate)
  return {
    level: Math.min(1, (db + 60) / 45),
    brightness: Math.min(1, Math.sqrt(changes / energy) / reference),
  }
}

// Read the RMS amplitude of a short window. Neither source connects to the
// speakers here. Only the remote audio element may play through the device.
export function levelReader(context: AudioContext, stream: MediaStream) {
  const analyser = context.createAnalyser()
  analyser.fftSize = 2048
  context.createMediaStreamSource(stream).connect(analyser)
  const samples = new Float32Array(analyser.fftSize)
  return () => {
    analyser.getFloatTimeDomainData(samples)
    return measureSignal(samples, context.sampleRate)
  }
}

const prompt = 'You’re connected. Say hello or ask a question.'
const quiet =
  'No microphone signal yet. Speak near your microphone or check your selected input.'
const weak =
  'The microphone signal is very low. Move closer or check your input volume.'
const noReply =
  'Take your time. If you expected a reply, you can also use Chat.'

// These hints describe locally observed audio. Microphone activity alone
// does not tell us whether the provider recognized or received any words.
export class CallSignals {
  private inputCheckAt = 0
  private inputAt = 0
  private outputUntil = 0
  private hint = ''
  private nearLimit = false
  private speaking = false
  private paused = false
  private lowSignal = false
  private quietMode = false

  constructor(private readonly events: SessionEvents) {}

  private show(message: string) {
    if (this.nearLimit || this.hint === message) return
    this.hint = message
    this.events.notice(message)
  }

  connected() {
    this.inputCheckAt = Date.now() + 6000
    this.events.activity('listening')
    if (!this.events.muted() && !this.quietMode) this.show(prompt)
  }

  limit() {
    this.show('The call limit is close. Finish your update or switch to Chat.')
    this.nearLimit = true
  }

  resetInput() {
    this.inputAt = 0
    this.lowSignal = false
    this.inputCheckAt = Date.now() + 6000
    this.show('')
  }

  quiet(enabled: boolean) {
    this.quietMode = enabled
    this.events.quiet(enabled)
  }

  // A confirmed control is itself the response. It need not produce audio.
  commandReceived() {
    this.inputAt = 0
    this.inputCheckAt = 0
    if (!this.paused) this.show('')
  }

  sample(mic: Signal, speaker: Signal, micUnavailable: boolean) {
    const now = Date.now()
    const input = micUnavailable || this.events.muted() ? silence : mic
    this.events.levels({
      input: input.level,
      inputBrightness: input.brightness,
      output: speaker.level,
      outputBrightness: speaker.brightness,
    })
    // Bridge brief pauses between syllables without flickering the status.
    if (speaker.level > 0.18) this.outputUntil = now + 350
    const speaking = now < this.outputUntil
    if (this.speaking !== speaking) {
      this.speaking = speaking
      this.events.activity(speaking ? 'speaking' : 'listening')
    }

    if (this.paused !== micUnavailable) {
      this.paused = micUnavailable
      this.events.micUnavailable?.(micUnavailable)
      this.resetInput()
    }
    if (this.events.muted()) return
    if (micUnavailable) {
      this.show(
        'Microphone input paused. Check your device or system mute setting.',
      )
      return
    }
    if (this.quietMode) return

    if (input.level > 0) this.lowSignal = true
    if (speaking) {
      this.inputAt = 0
      this.show('')
    } else if (input.level >= 0.3) {
      this.inputCheckAt = 0
      this.inputAt = now
      this.show('')
    } else if (this.inputAt && now - this.inputAt >= 8000) {
      this.show(noReply)
    } else if (this.inputCheckAt && now >= this.inputCheckAt) {
      this.show(this.lowSignal ? weak : quiet)
    }
  }
}
