import type { LiveActions, SessionEvents, VoiceSession } from './session'

// WebRTC exchanges media only. All commands and tool results use the backend.
export class RealtimeAudio implements VoiceSession {
  private stream?: MediaStream
  private player?: AudioContext
  private peer?: RTCPeerConnection
  private id?: string
  private setupTimer?: number
  private expiry?: number
  private warning?: number
  private meter?: number

  constructor(
    private readonly events: SessionEvents,
    private readonly api: LiveActions,
  ) {}

  async start() {
    this.setupTimer = window.setTimeout(
      () => this.events.fail('Call setup timed out. Try again or use Chat.'),
      25000,
    )
    try {
      // Activate playback from the user gesture before requesting the microphone.
      const player = await this.openPlayer()
      if (!this.events.active()) return
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true },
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
      const peer = this.preparePeer(player, mic, stream)
      await this.negotiate(peer)
    } catch (error) {
      this.events.fail(
        error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Allow microphone and audio access or continue in Chat.'
          : 'Unable to connect. Check call availability or use Chat.',
      )
    }
  }

  private async openPlayer() {
    const player = new AudioContext()
    this.player = player
    await player.resume()
    if (player.state !== 'running') throw new Error('Playback blocked.')
    player.onstatechange = () => {
      if (player.state !== 'running')
        this.events.fail('Audio playback stopped. Please continue in Chat.')
    }
    return player
  }

  private preparePeer(
    player: AudioContext,
    mic: MediaStreamTrack,
    stream: MediaStream,
  ) {
    const peer = new RTCPeerConnection()
    this.peer = peer
    peer.addTrack(mic, stream)
    peer.onconnectionstatechange = () => {
      if (!this.events.active()) return
      if (peer.connectionState === 'connected') {
        window.clearTimeout(this.setupTimer)
        mic.enabled = !this.events.muted()
        this.events.activity('listening')
      } else if (
        ['closed', 'failed', 'disconnected'].includes(peer.connectionState)
      ) {
        this.events.fail('Call ended. You can continue in Chat.')
      }
    }
    peer.ontrack = ({ track }) => {
      if (!this.events.active()) return
      try {
        this.playTrack(player, track)
      } catch {
        this.events.fail('Enable audio playback or continue in Chat.')
      }
    }
    return peer
  }

  private playTrack(player: AudioContext, track: MediaStreamTrack) {
    track.onended = () =>
      this.events.fail('The call ended. You can continue in Chat.')
    const incoming = player.createMediaStreamSource(new MediaStream([track]))
    const analyser = player.createAnalyser()
    incoming.connect(analyser)
    analyser.connect(player.destination)

    const samples = new Float32Array(analyser.fftSize)
    window.clearInterval(this.meter)
    this.meter = window.setInterval(() => {
      if (
        !this.events.active() ||
        this.events.muted() ||
        this.peer?.connectionState !== 'connected'
      )
        return
      analyser.getFloatTimeDomainData(samples)
      this.events.activity(
        samples.some((n) => Math.abs(n) > 0.01) ? 'speaking' : 'listening',
      )
    }, 180)
  }

  private async negotiate(peer: RTCPeerConnection) {
    const offer = await peer.createOffer()
    if (!this.events.active()) return
    if (!offer.sdp) throw new Error('Missing audio offer.')
    await peer.setLocalDescription(offer)
    if (!this.events.active()) return

    const answer = await this.api.open(offer.sdp)
    if (!this.events.active()) {
      // The owner may have ended the call while the server allocated it.
      this.endRemote(answer.id)
      return
    }
    this.id = answer.id
    this.setDeadline(answer.seconds)
    await peer.setRemoteDescription({ type: 'answer', sdp: answer.sdp })
  }

  private setDeadline(seconds: number) {
    if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > 3600)
      throw new Error('Invalid deadline.')
    const ms = seconds * 1000
    this.warning = window.setTimeout(
      () =>
        this.events.notice(
          'The call limit is close. Finish your update or switch to Chat.',
        ),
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
    window.clearInterval(this.meter)
    this.stream?.getTracks().forEach((track) => track.stop())
    this.peer?.close()
    if (this.player && this.player.state !== 'closed')
      void this.player
        .close()
        .catch(() => console.warn('Unable to release the audio player.'))
    if (this.id) this.endRemote(this.id)
  }
}
