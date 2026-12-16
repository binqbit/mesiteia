import type { Page } from '@playwright/test'

export type Fixture = {
  starts: number
  playback: string[]
  speak?: (text?: string) => void
  inputLocales?: string[]
  outputLocales?: string[]
  microphone?: MediaStreamTrack
  constraints?: MediaStreamConstraints
  ready?: () => void
  incomingAudio?: () => void
}

declare global {
  interface Window {
    voiceFixture: Fixture
  }
}

export async function mockPeer(page: Page, mediaFailure = '') {
  await page.addInitScript((failure) => {
    const fixture: Fixture = { starts: 0, playback: [] }
    window.voiceFixture = fixture
    Object.defineProperty(window, 'SpeechRecognition', { value: undefined })
    Object.defineProperty(window, 'webkitSpeechRecognition', {
      value: undefined,
    })
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: async (constraints: MediaStreamConstraints) => {
          fixture.constraints = constraints
          if (failure) throw new DOMException('Private device details', failure)
          const synthetic = new AudioContext().createMediaStreamDestination()
            .stream
          fixture.microphone = synthetic.getAudioTracks()[0]
          return synthetic
        },
      },
    })
    class Peer {
      connectionState = 'new'
      onconnectionstatechange!: () => void
      ontrack!: (event: Pick<RTCTrackEvent, 'track'>) => void
      addTrack() {}
      async createOffer() {
        return { type: 'offer', sdp: 'mock-offer' }
      }
      async setLocalDescription() {}
      async setRemoteDescription(answer: RTCSessionDescriptionInit) {
        if (answer.sdp !== 'mock-answer') throw new Error('Unexpected answer')
        fixture.incomingAudio = () =>
          this.ontrack({ track: fixture.microphone!.clone() })
        fixture.ready = () => {
          this.connectionState = 'connected'
          this.onconnectionstatechange()
        }
      }
      close() {
        this.connectionState = 'closed'
      }
    }
    Object.defineProperty(window, 'RTCPeerConnection', { value: Peer })
  }, mediaFailure)
}
