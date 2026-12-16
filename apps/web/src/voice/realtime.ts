import type { VoiceControl } from '../../../../libs/common/voice'
import { AccessError, describeError } from '../api'
import { CallSignals, levelReader, silence } from './signals'
import type { LiveActions, SessionEvents, VoiceSession } from './session'

// A document policy and the user's permission are separate decisions.
export function microphoneBlocked() {
  type Policy = { allowsFeature(feature: string): boolean }
  const page = document as Document & {
    permissionsPolicy?: Policy
    featurePolicy?: Policy
  }
  const policy = page.permissionsPolicy ?? page.featurePolicy
  return policy?.allowsFeature?.('microphone') === false
}

function browserProblem(): string | undefined {
  if (!window.isSecureContext)
    return 'Open Mesiteia over HTTPS or on localhost to use a microphone.'
  if (microphoneBlocked())
    return 'This page blocks microphone access. Open Mesiteia directly or use Chat.'
  if (
    !navigator.mediaDevices?.getUserMedia ||
    !window.RTCPeerConnection ||
    !window.AudioContext
  )
    return 'This browser cannot start an audio call. Try a current browser or use Chat.'
}

function mediaProblem(error: unknown): string {
  if (error instanceof DOMException) {
    switch (error.name) {
      case 'NotAllowedError':
      case 'SecurityError':
        return 'Allow microphone access in your browser and system settings, then start a new call.'
      case 'NotFoundError':
        return 'No microphone was found. Connect one or continue in Chat.'
      case 'NotReadableError':
        return 'The microphone is busy or unavailable. Check other apps using it or continue in Chat.'
    }
  }
  return 'Could not start the audio connection. Check your network or use Chat.'
}

// WebRTC exchanges media only. All commands and tool results use the backend.
export class RealtimeAudio implements VoiceSession {
  private stream?: MediaStream
  private context?: AudioContext
  private readonly playback = new Audio()
  private outputLevel?: ReturnType<typeof levelReader>
  private readonly signals: CallSignals
  private peer?: RTCPeerConnection
  private id?: string
  private setupTimer?: number
  private expiry?: number
  private warning?: number
  private meter?: number
  private controlTimer?: number

  constructor(
    private readonly events: SessionEvents,
    private readonly api: LiveActions,
  ) {
    this.signals = new CallSignals(events)
  }

  async start() {
    const unavailable = browserProblem()
    if (unavailable) {
      this.events.fail(unavailable)
      return
    }
    this.setupTimer = window.setTimeout(
      () => this.events.fail('Call setup timed out. Try again or use Chat.'),
      25000,
    )
    try {
      // Resume the audio context during the user gesture, before permissions.
      const context = new AudioContext()
      this.context = context
      await context.resume().catch(() => {
        this.events.fail(
          'Enable audio playback for this site, then start a new call.',
        )
      })
      if (!this.events.active()) return
      if (context.state !== 'running') {
        this.events.fail(
          'Audio processing is unavailable. Please continue in Chat.',
        )
        return
      }
      context.onstatechange = () => {
        if (context.state !== 'running')
          this.events.fail('Audio processing stopped. Please continue in Chat.')
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        // Prefer browser DSP before transmission. Optional constraints keep
        // microphones without every processing feature usable.
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      })
      if (!this.events.active()) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }

      this.stream = stream
      const [mic] = stream.getAudioTracks()
      mic.enabled = false
      mic.onended = () =>
        this.events.fail(
          'The microphone disconnected. Use Chat or start a new call.',
        )
      const peer = this.preparePeer(context, mic, stream)
      await this.negotiate(peer)
    } catch (error) {
      this.events.fail(mediaProblem(error))
    }
  }

  private preparePeer(
    context: AudioContext,
    mic: MediaStreamTrack,
    stream: MediaStream,
  ) {
    const peer = new RTCPeerConnection()
    this.peer = peer
    const inputLevel = levelReader(context, stream)
    peer.addTrack(mic, stream)
    peer.onconnectionstatechange = () => {
      if (!this.events.active()) return
      if (peer.connectionState === 'connected') {
        window.clearTimeout(this.setupTimer)
        mic.enabled = !this.events.muted()
        this.signals.connected()
        window.clearInterval(this.meter)
        this.meter = window.setInterval(() => {
          if (!this.events.active()) return
          this.signals.sample(
            mic.enabled && !mic.muted ? inputLevel() : silence,
            this.outputLevel?.() ?? silence,
            mic.muted,
          )
        }, 32)
      } else if (
        ['closed', 'failed', 'disconnected'].includes(peer.connectionState)
      ) {
        this.events.fail('Call ended. You can continue in Chat.')
      }
    }
    peer.ontrack = ({ track }) => {
      if (!this.events.active() || this.playback.srcObject) return
      void this.playTrack(context, track).catch(() =>
        this.events.fail(
          'Enable audio playback for this site, then start a new call.',
        ),
      )
    }
    return peer
  }

  private async playTrack(context: AudioContext, track: MediaStreamTrack) {
    // A native media element drives WebRTC playout in Chromium. The analyser
    // is only a tap, so we never double-play the agent or feed the mic back.
    const stream = new MediaStream([track])
    const playback = this.playback
    track.onended = () =>
      this.events.fail('The call ended. You can continue in Chat.')
    playback.onerror = () =>
      this.events.fail(
        'Audio playback failed. Check your speakers or continue in Chat.',
      )
    playback.srcObject = stream
    await playback.play()
    if (!this.events.active()) return
    playback.onpause = () =>
      this.events.fail('Audio playback stopped. Please continue in Chat.')
    this.outputLevel = levelReader(context, stream)
  }

  private async negotiate(peer: RTCPeerConnection) {
    const offer = await peer.createOffer()
    if (!this.events.active()) return
    if (!offer.sdp) throw new Error('Missing audio offer.')
    await peer.setLocalDescription(offer)
    if (!this.events.active()) return

    const answer = await this.api.open(offer.sdp).catch((error) => {
      // These are the same public command errors used by Chat. Keep low-level
      // WebRTC and microphone diagnostics out of the command error path.
      this.events.fail(describeError(error))
    })
    if (!answer) return
    if (!this.events.active()) {
      // The owner may have ended the call while the server allocated it.
      this.endRemote(answer.id)
      return
    }
    this.id = answer.id
    this.setDeadline(answer.seconds)
    await peer.setRemoteDescription({ type: 'answer', sdp: answer.sdp })
    if (this.events.active() && answer.controls && this.api.controls)
      this.watchControls(answer.id, this.api.controls)
  }

  private watchControls(
    id: string,
    read: NonNullable<LiveActions['controls']>,
  ) {
    // One request at a time. An old call cannot change the next call's settings.
    let after = 0
    const poll = async () => {
      if (!this.events.active()) return
      let delay = 700
      try {
        const commands = await read(id, after)
        for (const command of commands) {
          if (!this.events.active()) return
          if (!Number.isSafeInteger(command.seq) || command.seq <= after)
            continue
          after = command.seq
          this.control(command)
        }
      } catch (error) {
        if (error instanceof AccessError) {
          this.events.fail(describeError(error))
          return
        }
        // The audio path can remain healthy through a transient API outage.
        delay = 1800
      }
      if (this.events.active())
        this.controlTimer = window.setTimeout(poll, delay)
    }
    this.controlTimer = window.setTimeout(poll, 700)
  }

  private control(command: VoiceControl) {
    this.signals.commandReceived()
    const current = Math.round(this.playback.volume * 100)
    switch (command.action) {
      case 'end':
        return this.events.end()
      case 'quiet':
      case 'resume':
        return this.signals.quiet(command.action === 'quiet')
      case 'show':
        return this.events.volume(current)
      case 'quieter':
        return this.setVolume(current - 20)
      case 'louder':
        return this.setVolume(current + 20)
      case 'set':
        if (command.percent !== undefined) this.setVolume(command.percent)
    }
  }

  setVolume(percent: number) {
    if (!Number.isInteger(percent)) return
    const target = Math.max(0, Math.min(100, percent))
    try {
      this.playback.volume = target / 100
      if (Math.round(this.playback.volume * 100) === target)
        return this.events.volume(target)
    } catch {
      // Some devices only support changing volume with hardware controls.
    }
    this.events.volume(undefined)
  }

  private setDeadline(seconds: number) {
    if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > 3600)
      throw new Error('Invalid deadline.')
    const ms = seconds * 1000
    this.events.deadline?.(Date.now() + ms)
    this.warning = window.setTimeout(
      () => this.signals.limit(),
      Math.max(0, ms - 10000),
    )
    this.expiry = window.setTimeout(
      () => this.events.fail('The call limit was reached. Continue in Chat.'),
      ms,
    )
  }

  mute(muted: boolean) {
    const mic = this.stream?.getAudioTracks()[0]
    if (mic) mic.enabled = !muted && this.peer?.connectionState === 'connected'
    this.signals.resetInput()
  }

  private endRemote(id: string) {
    void this.api.end(id).catch(() => {
      // Local media is already stopped. The backend owns the hard deadline.
      console.warn('The call ended locally without a server confirmation.')
    })
  }

  stop() {
    window.clearTimeout(this.setupTimer)
    window.clearTimeout(this.expiry)
    window.clearTimeout(this.warning)
    window.clearTimeout(this.controlTimer)
    window.clearInterval(this.meter)
    this.stream?.getTracks().forEach((track) => track.stop())
    this.playback.onpause = null
    this.playback.onerror = null
    this.playback.pause()
    this.playback.srcObject = null
    this.peer?.close()
    if (this.context && this.context.state !== 'closed')
      void this.context
        .close()
        .catch(() => console.warn('Unable to release the audio player.'))
    if (this.id) this.endRemote(this.id)
  }
}
