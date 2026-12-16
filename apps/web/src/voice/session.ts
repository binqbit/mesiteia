import type { Result } from '../../../../libs/common/contract'

export type Activity = 'listening' | 'thinking' | 'speaking'

export interface VoiceSession {
  start(): Promise<void>
  stop(): void
  mute(muted: boolean): void
}

export interface LiveActions {
  open(sdp: string): Promise<NonNullable<Result['call']>>
  end(id: string): Promise<unknown>
}

export interface SessionEvents {
  active(): boolean
  muted(): boolean
  activity(value: Activity): void
  /** Local microphone amplitude from 0 to 1, independent of agent playback. */
  inputLevel?(level: number): void
  /** Input suspended by the capture device or browser, distinct from mute. */
  micUnavailable?(value: boolean): void
  deadline?(at: number): void
  notice(message: string): void
  fail(message: string): void
}
