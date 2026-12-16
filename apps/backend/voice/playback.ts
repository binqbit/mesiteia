// Semantic VAD detects turn boundaries, but a speech start alone could be a
// short acknowledgement. Leave the current reply audible for a small overlap.
// If speech continues, yield without waiting for a transcript or another model.
const overlapMs = 550

export class Playback {
  private current?: string
  private guard?: ReturnType<typeof setTimeout>
  private sustained = false
  private readonly cancelled = new Set<string>()
  private readonly cleared = new Set<string>()

  constructor(
    private readonly send: (event: object) => void,
    private readonly generation: () => string | undefined,
    private readonly failed: () => void,
  ) {}

  get playing() {
    return !!this.current && !this.cleared.has(this.current)
  }

  started(id: string) {
    this.current = id
    if (this.sustained || this.cancelled.has(id)) this.interrupt()
  }

  stopped(id: string) {
    if (id === this.current) this.current = undefined
  }

  listen() {
    this.release()
    this.guard = setTimeout(() => {
      this.sustained = true
      try {
        this.interrupt()
      } catch {
        this.failed()
      }
    }, overlapMs)
    this.guard.unref()
  }

  stopGuard() {
    clearTimeout(this.guard)
  }

  release() {
    this.stopGuard()
    this.sustained = false
  }

  generationStarted() {
    if (this.sustained) this.interrupt()
  }

  interrupt() {
    const id = this.generation()
    if (id && !this.cancelled.has(id)) {
      this.cancelled.add(id)
      this.send({ type: 'response.cancel', response_id: id })
    }
    // WebRTC owns truncation. Never estimate the audio offset from wall time.
    if (this.current && this.playing) {
      this.cleared.add(this.current)
      this.send({ type: 'output_audio_buffer.clear' })
    }
  }
}
