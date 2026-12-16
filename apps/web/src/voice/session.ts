import type { Result } from '../../../../libs/common/contract'
import type { VoiceControl } from '../../../../libs/common/voice'

export type Activity = 'listening' | 'thinking' | 'speaking'

// Each channel has its own amplitude and spectral emphasis, normalized to 0–1.
export interface VoiceLevels {
  input: number
  output: number
  inputBrightness: number
  outputBrightness: number
}

export interface VoiceSession {
  start(): Promise<void>
  stop(): void
  mute(muted: boolean): void
  setVolume?(percent: number): void
}

export interface LiveActions {
  open(sdp: string): Promise<NonNullable<Result['call']>>
  end(id: string): Promise<unknown>
  controls?(id: string, after: number): Promise<VoiceControl[]>
}

export interface SessionEvents {
  active(): boolean
  muted(): boolean
  activity(value: Activity): void
  levels(signal: VoiceLevels): void
  volume(percent: number | undefined): void
  quiet(enabled: boolean): void
  end(): void
  /** Input suspended by the capture device or browser, distinct from mute. */
  micUnavailable?(value: boolean): void
  recognitionLanguage?(language?: string): void
  deadline?(at: number): void
  notice(message: string): void
  fail(message: string): void
}
